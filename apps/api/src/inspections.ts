import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { EncryptionUnavailable, signInFor, SignInMissing } from "@website-to-agent/connections";
import { inspectSite, siteInspectionSchema, type InspectSiteOptions, type SiteInspection } from "@website-to-agent/inspection";
import { logEvent } from "@website-to-agent/observability";
import { limiterFromEnv, type TenantLimiter } from "@website-to-agent/rate-limit";
import { redactError } from "@website-to-agent/secrets";
import { pathSchema } from "@website-to-agent/workflow-engine";
import type { SignIn } from "@website-to-agent/workflow-engine/session.js";
import { actor, authOf, idParams, parse, requireRole } from "./http.js";

const createBody = z
  .object({ connectionId: z.string().min(1).max(64), path: pathSchema, signIn: z.boolean().default(false) })
  .strict();

/** A run that never finished (for example the API was restarted) is reported as failed after this long. */
const STALE_AFTER_SEC = 120;

export interface InspectionOptions {
  /** Injected for tests; defaults to the real browser inspection. */
  inspector?: (options: InspectSiteOptions) => Promise<SiteInspection>;
  limiter?: TenantLimiter;
}

interface InspectionRow {
  id: string;
  connectionId: string;
  path: string;
  signedIn: number;
  status: string;
  resultJson: string | null;
  error: string | null;
  createdAt: string;
  ageSec: number;
}

/** Returns a function that waits for running inspections; call it before closing the database. */
export function registerInspectionRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  options: InspectionOptions = {}
): () => Promise<void> {
  const inspector = options.inspector ?? inspectSite;
  const limiter = options.limiter ?? limiterFromEnv();
  const running = new Set<Promise<void>>();

  async function run(id: string, tenantId: string, limitKey: string, target: InspectSiteOptions): Promise<void> {
    const started = Date.now();
    let status = "succeeded";
    let resultJson: string | null = null;
    let error: string | null = null;
    try {
      resultJson = JSON.stringify(await inspector(target));
    } catch (err) {
      status = "failed";
      error = redactError(err).slice(0, 300);
    } finally {
      limiter.end(limitKey);
    }
    db.prepare(
      "UPDATE inspections SET status = ?, result_json = ?, error = ?, finished_at = datetime('now') WHERE id = ? AND tenant_id = ?"
    ).run(status, resultJson, error, id, tenantId);
    logEvent("inspection", { tenantId, status, durationMs: Date.now() - started });
  }

  app.post("/inspections", async (req, reply) => {
    if (!requireRole(req, reply, "operator")) return reply;
    const body = parse(createBody, req.body, reply, "body");
    if (!body) return reply;
    const tenantId = authOf(req).tenantId;
    const conn = db
      .prepare("SELECT base_url AS baseUrl, status FROM website_connections WHERE id = ? AND tenant_id = ?")
      .get(body.connectionId, tenantId) as { baseUrl: string; status: string } | undefined;
    if (!conn) return reply.code(404).send({ ok: false, error: "connection not found" });
    if (conn.status === "pending") return reply.code(409).send({ ok: false, error: "connection_pending" });
    if (conn.status !== "active") return reply.code(409).send({ ok: false, error: "connection_disabled" });
    let signIn: SignIn | false = false;
    if (body.signIn) {
      try {
        signIn = signInFor(db, tenantId, body.connectionId, conn.baseUrl);
      } catch (err) {
        if (err instanceof SignInMissing || err instanceof EncryptionUnavailable) return reply.code(409).send({ ok: false, error: err.message });
        throw err;
      }
    }

    const limitKey = `inspect:${tenantId}`;
    const gate = limiter.begin(limitKey);
    if (!gate.allowed) {
      reply.header("retry-after", String(gate.retryAfterSec));
      return reply.code(429).send({ ok: false, error: "rate_limited", retryAfterSec: gate.retryAfterSec });
    }
    const id = randomUUID();
    try {
      db.prepare(
        "INSERT INTO inspections (id, tenant_id, connection_id, path, signed_in, status) VALUES (?, ?, ?, ?, ?, 'running')"
      ).run(id, tenantId, body.connectionId, body.path, body.signIn ? 1 : 0);
      db.prepare(
        "INSERT INTO audit_events (id, tenant_id, actor, action, target) VALUES (?, ?, ?, 'inspection.run', ?)"
      ).run(randomUUID(), tenantId, actor(req), body.connectionId);
    } catch (err) {
      limiter.end(limitKey);
      throw err;
    }
    const job = run(id, tenantId, limitKey, { baseUrl: conn.baseUrl, path: body.path, signIn })
      .catch((err: unknown) => logEvent("inspection.error", { tenantId, error: redactError(err) }))
      .finally(() => running.delete(job));
    running.add(job);
    return reply.code(202).send({ ok: true, id, status: "running" });
  });

  app.get("/inspections/:id", async (req, reply) => {
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    const row = db
      .prepare(
        `SELECT id, connection_id AS connectionId, path, signed_in AS signedIn, status, result_json AS resultJson, error,
                created_at AS createdAt, CAST(strftime('%s', 'now') - strftime('%s', created_at) AS INTEGER) AS ageSec
         FROM inspections WHERE id = ? AND tenant_id = ?`
      )
      .get(params.id, authOf(req).tenantId) as InspectionRow | undefined;
    if (!row) return reply.code(404).send({ ok: false, error: "inspection not found" });
    const stale = row.status === "running" && row.ageSec > STALE_AFTER_SEC;
    const result = row.resultJson ? siteInspectionSchema.parse(JSON.parse(row.resultJson)) : null;
    return {
      ok: true,
      inspection: {
        id: row.id,
        connectionId: row.connectionId,
        path: row.path,
        signedIn: row.signedIn === 1,
        status: stale ? "failed" : row.status,
        error: stale ? "the inspection was interrupted; run it again" : row.error,
        createdAt: row.createdAt,
        result,
      },
    };
  });

  return async () => {
    await Promise.allSettled([...running]);
  };
}
