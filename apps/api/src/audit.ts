import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { authOf, parse } from "./http.js";
import { pageQuery, toPage } from "./paging.js";

const listQuery = z
  .object({ ...pageQuery, action: z.string().max(60).regex(/^[a-z]+\.[a-z_]+$/).optional() })
  .strict();

export function registerAuditRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get("/audit-events", async (req, reply) => {
    const query = parse(listQuery, req.query, reply, "query");
    if (!query) return reply;
    const tenantId = authOf(req).tenantId;
    const rows = db
      .prepare(
        `SELECT a.rowid AS seq, a.id, a.actor, a.action, a.target, a.created_at AS createdAt,
                k.name AS actorName, COALESCE(w.stable_name, rw.stable_name, c.base_url, tk.name) AS targetName
         FROM audit_events a
         LEFT JOIN mcp_keys k ON a.actor = 'key:' || k.id AND k.tenant_id = a.tenant_id
         LEFT JOIN workflows w ON w.id = a.target AND w.tenant_id = a.tenant_id
         LEFT JOIN execution_runs r ON r.id = a.target AND r.tenant_id = a.tenant_id
         LEFT JOIN workflow_versions rv ON rv.id = r.workflow_version_id AND rv.tenant_id = a.tenant_id
         LEFT JOIN workflows rw ON rw.id = rv.workflow_id AND rw.tenant_id = a.tenant_id
         LEFT JOIN website_connections c ON c.id = a.target AND c.tenant_id = a.tenant_id
         LEFT JOIN mcp_keys tk ON tk.id = a.target AND tk.tenant_id = a.tenant_id
         WHERE a.tenant_id = ? AND (? IS NULL OR a.action = ?) AND (? IS NULL OR a.rowid < ?)
         ORDER BY a.rowid DESC LIMIT ?`
      )
      .all(
        tenantId,
        query.action ?? null,
        query.action ?? null,
        query.before ?? null,
        query.before ?? null,
        query.limit + 1
      ) as { seq: number }[];
    const { items, nextBefore } = toPage(rows, query.limit);
    return { ok: true, events: items, nextBefore };
  });
}
