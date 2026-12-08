import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { createMcpKey, revokeMcpKey } from "@website-to-agent/auth";
import { actor, authOf, emptyBody, idParams, parse, requireRole } from "./http.js";

const createKeyBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    role: z.enum(["owner", "operator", "viewer"]),
  })
  .strict();

export function registerKeyRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.post("/mcp-keys", async (req, reply) => {
    if (!requireRole(req, reply, "owner")) return reply;
    const body = parse(createKeyBody, req.body, reply, "body");
    if (!body) return reply;
    const created = createMcpKey(db, authOf(req).tenantId, body.name, body.role, actor(req));
    return reply.code(201).send({ ok: true, ...created, role: body.role });
  });

  app.get("/mcp-keys", async (req, reply) => {
    if (!requireRole(req, reply, "owner")) return reply;
    const rows = db
      .prepare(
        "SELECT id, name, role, revoked, created_at AS createdAt FROM mcp_keys WHERE tenant_id = ? ORDER BY created_at"
      )
      .all(authOf(req).tenantId);
    return { ok: true, keys: rows };
  });

  app.post("/mcp-keys/:id/revoke", async (req, reply) => {
    if (!requireRole(req, reply, "owner")) return reply;
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    if (parse(emptyBody, req.body, reply, "body") === undefined && reply.sent) return reply;
    if (!revokeMcpKey(db, authOf(req).tenantId, params.id, actor(req))) {
      return reply.code(404).send({ ok: false, error: "key not found" });
    }
    return reply.send({ ok: true, revoked: true });
  });
}
