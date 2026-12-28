import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { EncryptionUnavailable, removeSignIn, saveSignIn, signInSchema } from "@website-to-agent/connections";
import { redactText } from "@website-to-agent/secrets";
import { parseSite, SiteNotAllowed, type Site, type SiteKind } from "@website-to-agent/workflow-engine/site-policy.js";
import { audit } from "./audit-log.js";
import { actor, authOf, emptyBody, idParams, parse, requireRole } from "./http.js";

const connectionBody = z.object({ baseUrl: z.string().trim().max(500) }).strict();

interface ConnectionRow {
  id: string;
  baseUrl: string;
  status: string;
  approvedAt: string | null;
}

function kindOf(baseUrl: string): SiteKind | "not_allowed" {
  try {
    return parseSite(baseUrl).kind;
  } catch {
    // Connected before the server's policy changed (for example local sites in production).
    return "not_allowed";
  }
}

export function registerConnectionRoutes(app: FastifyInstance, db: DatabaseSync): void {
  const load = (tenantId: string, id: string) =>
    db
      .prepare("SELECT id, base_url AS baseUrl, status, approved_at AS approvedAt FROM website_connections WHERE id = ? AND tenant_id = ?")
      .get(id, tenantId) as ConnectionRow | undefined;
  const setStatus = (tenantId: string, id: string, status: string) =>
    db.prepare("UPDATE website_connections SET status = ? WHERE id = ? AND tenant_id = ?").run(status, id, tenantId);

  app.post("/connections", async (req, reply) => {
    if (!requireRole(req, reply, "operator")) return reply;
    const body = parse(connectionBody, req.body, reply, "body");
    if (!body) return reply;
    const tenantId = authOf(req).tenantId;
    let site: Site;
    try {
      site = parseSite(body.baseUrl);
    } catch (err) {
      if (!(err instanceof SiteNotAllowed)) throw err;
      const host = URL.canParse(body.baseUrl) ? new URL(body.baseUrl).hostname : "";
      audit(db, tenantId, actor(req), "connection.refuse", redactText(host || "invalid address").slice(0, 200));
      return reply.code(400).send({ ok: false, error: err.message });
    }
    // Public websites wait for an owner; websites on this computer or listed by the operator do not.
    const status = site.kind === "public" ? "pending" : "active";
    const id = randomUUID();
    db.prepare(
      `INSERT INTO website_connections (id, tenant_id, base_url, status, approved_by, approved_at)
       VALUES (?, ?, ?, ?, ?, CASE WHEN ? = 'active' THEN datetime('now') END)`
    ).run(id, tenantId, site.origin, status, status === "active" ? `policy:${site.kind}` : null, status);
    audit(db, tenantId, actor(req), "connection.create", id);
    return reply.code(201).send({ ok: true, id, baseUrl: site.origin, status });
  });

  app.get("/connections", async (req) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.base_url AS baseUrl, c.status, c.created_at AS createdAt, c.approved_at AS approvedAt,
           s.updated_at AS signInSavedAt, s.path AS signInPath,
           (SELECT COUNT(*) FROM workflows w WHERE w.connection_id = c.id AND w.tenant_id = c.tenant_id) AS workflowCount
         FROM website_connections c
         LEFT JOIN connection_sign_ins s ON s.connection_id = c.id AND s.tenant_id = c.tenant_id
         WHERE c.tenant_id = ? ORDER BY c.rowid DESC`
      )
      .all(authOf(req).tenantId) as ({ baseUrl: string } & Record<string, unknown>)[];
    return { ok: true, connections: rows.map((row) => ({ ...row, kind: kindOf(row.baseUrl) })) };
  });

  /** Owner-only actions on one connection. The handler returns the new status. */
  function ownerAction(name: string, run: (row: ConnectionRow, tenantId: string, who: string) => string | { conflict: string }): void {
    app.post(`/connections/:id/${name}`, async (req, reply) => {
      if (!requireRole(req, reply, "owner")) return reply;
      const params = parse(idParams, req.params, reply, "params");
      if (!params) return reply;
      if (parse(emptyBody, req.body, reply, "body") === undefined && reply.sent) return reply;
      const tenantId = authOf(req).tenantId;
      const row = load(tenantId, params.id);
      if (!row) return reply.code(404).send({ ok: false, error: "connection not found" });
      const result = run(row, tenantId, actor(req));
      if (typeof result !== "string") return reply.code(409).send({ ok: false, error: result.conflict });
      return reply.send({ ok: true, status: result });
    });
  }

  ownerAction("approve", (row, tenantId, who) => {
    if (row.status !== "pending") return { conflict: "this website is not waiting for approval" };
    db.prepare("UPDATE website_connections SET status = 'active', approved_by = ?, approved_at = datetime('now') WHERE id = ? AND tenant_id = ?").run(
      who,
      row.id,
      tenantId
    );
    audit(db, tenantId, who, "connection.approve", row.id);
    return "active";
  });
  ownerAction("disable", (row, tenantId, who) => {
    if (row.status !== "disabled") {
      setStatus(tenantId, row.id, "disabled");
      audit(db, tenantId, who, "connection.disable", row.id);
    }
    return "disabled";
  });
  ownerAction("enable", (row, tenantId, who) => {
    if (row.status !== "disabled") return row.status;
    // Enabling is not a way around approval.
    const status = row.approvedAt ? "active" : "pending";
    setStatus(tenantId, row.id, status);
    audit(db, tenantId, who, "connection.enable", row.id);
    return status;
  });
  ownerAction("sign-in/remove", (row, tenantId, who) => {
    if (removeSignIn(db, tenantId, row.id)) audit(db, tenantId, who, "connection.sign_in_remove", row.id);
    return row.status;
  });

  // Write-only: the details can be replaced or removed, never read back.
  app.post("/connections/:id/sign-in", async (req, reply) => {
    if (!requireRole(req, reply, "owner")) return reply;
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    const body = parse(signInSchema, req.body, reply, "body");
    if (!body) return reply;
    const tenantId = authOf(req).tenantId;
    const row = load(tenantId, params.id);
    if (!row) return reply.code(404).send({ ok: false, error: "connection not found" });
    try {
      saveSignIn(db, tenantId, row.id, body, actor(req));
    } catch (err) {
      if (err instanceof EncryptionUnavailable) return reply.code(503).send({ ok: false, error: err.message });
      throw err;
    }
    audit(db, tenantId, actor(req), "connection.sign_in_save", row.id);
    return reply.send({ ok: true, status: row.status });
  });
}
