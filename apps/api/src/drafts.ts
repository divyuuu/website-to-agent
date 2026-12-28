import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { DraftFailed, draftWorkflow, estimateCostUsd, PROMPT_VERSION, type DraftProvider, type DraftUsage } from "@website-to-agent/ai-drafting";
import { siteInspectionSchema } from "@website-to-agent/inspection";
import { logEvent } from "@website-to-agent/observability";
import { limiterFromEnv } from "@website-to-agent/rate-limit";
import { redactError, redactText } from "@website-to-agent/secrets";
import type { WorkflowDefinition } from "@website-to-agent/workflow-engine";
import { audit } from "./audit-log.js";
import { actor, authOf, idParams, parse, requireRole } from "./http.js";

const draftBody = z.object({ task: z.string().trim().min(5, "describe the task in a few words").max(500) }).strict();

/** AI_DRAFTS_PER_DAY: requests per tenant in any 24 hours. Every request counts, also a failed one. */
export function draftsPerDayFromEnv(): number {
  const value = Number(process.env.AI_DRAFTS_PER_DAY?.trim() || "20");
  if (!Number.isInteger(value) || value < 0) throw new Error("AI_DRAFTS_PER_DAY must be a whole number");
  return value;
}

interface InspectionRow {
  connectionId: string;
  connectionStatus: string;
  path: string;
  signedIn: number;
  status: string;
  resultJson: string | null;
}

/** Turns an inspection and one sentence into a draft. Nothing is proposed, approved or run here. */
export function registerDraftRoutes(app: FastifyInstance, db: DatabaseSync, provider: DraftProvider | null): void {
  const limiter = limiterFromEnv();
  const perDay = draftsPerDayFromEnv();

  app.post("/inspections/:id/draft", async (req, reply) => {
    if (!requireRole(req, reply, "operator")) return reply;
    if (!provider) return reply.code(503).send({ ok: false, error: "ai_disabled" });
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    const body = parse(draftBody, req.body, reply, "body");
    if (!body) return reply;
    const tenantId = authOf(req).tenantId;
    const row = db
      .prepare(
        `SELECT i.connection_id AS connectionId, c.status AS connectionStatus, i.path, i.signed_in AS signedIn, i.status, i.result_json AS resultJson
         FROM inspections i JOIN website_connections c ON c.id = i.connection_id AND c.tenant_id = i.tenant_id
         WHERE i.id = ? AND i.tenant_id = ?`
      )
      .get(params.id, tenantId) as InspectionRow | undefined;
    if (!row) return reply.code(404).send({ ok: false, error: "inspection not found" });
    if (row.connectionStatus !== "active") return reply.code(409).send({ ok: false, error: row.connectionStatus === "pending" ? "connection_pending" : "connection_disabled" });
    if (row.status !== "succeeded" || !row.resultJson) return reply.code(409).send({ ok: false, error: "the inspection has no result to draft from" });

    const { used } = db
      .prepare("SELECT COUNT(*) AS used FROM ai_drafts WHERE tenant_id = ? AND created_at > datetime('now', '-1 day')")
      .get(tenantId) as { used: number };
    if (used >= perDay) return reply.code(429).send({ ok: false, error: "ai_quota_reached" });
    const limitKey = `draft:${tenantId}`;
    const gate = limiter.begin(limitKey);
    if (!gate.allowed) {
      reply.header("retry-after", String(gate.retryAfterSec));
      return reply.code(429).send({ ok: false, error: "rate_limited", retryAfterSec: gate.retryAfterSec });
    }

    const id = randomUUID();
    const started = Date.now();
    const finish = (status: string, usage: DraftUsage | undefined, definition: WorkflowDefinition | null, error: string | null) => {
      const costUsd = usage ? estimateCostUsd(usage) : null;
      db.prepare(
        `UPDATE ai_drafts SET status = ?, model = COALESCE(?, model), definition = ?, error = ?, attempts = ?, input_tokens = ?, output_tokens = ?,
           cost_usd = ?, finished_at = datetime('now') WHERE id = ? AND tenant_id = ?`
      ).run(status, usage?.model ?? null, definition ? JSON.stringify(definition) : null, error, usage?.attempts ?? 0, usage?.inputTokens ?? 0, usage?.outputTokens ?? 0, costUsd, id, tenantId);
      logEvent("ai_draft", { tenantId, status, model: usage?.model ?? provider.model, attempts: usage?.attempts ?? 0, inputTokens: usage?.inputTokens ?? 0, outputTokens: usage?.outputTokens ?? 0, costUsd, durationMs: Date.now() - started });
    };
    try {
      db.prepare("INSERT INTO ai_drafts (id, tenant_id, inspection_id, actor, task, provider, model, prompt_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
        id, tenantId, params.id, actor(req), redactText(body.task), provider.name, provider.model, PROMPT_VERSION
      );
      audit(db, tenantId, actor(req), "workflow.draft_ai", row.connectionId);
      const page = siteInspectionSchema.parse(JSON.parse(row.resultJson));
      const { definition, usage } = await draftWorkflow({ provider, page, path: row.path, signedIn: row.signedIn === 1, task: body.task });
      finish("succeeded", usage, definition, null);
      return { ok: true, id, definition, model: usage.model };
    } catch (err) {
      const known = err instanceof DraftFailed;
      finish("failed", known ? err.usage : undefined, null, known ? err.message : "internal error");
      if (!known) throw err;
      if (err.detail) logEvent("ai_draft.error", { tenantId, error: redactError(err.detail) });
      return reply.code(err.kind === "unavailable" ? 503 : 422).send({ ok: false, error: err.message });
    } finally {
      limiter.end(limitKey);
    }
  });
}
