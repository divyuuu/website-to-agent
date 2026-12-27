import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { resolveAuth, canPerform, actorOf, type AuthContext, type KeyRole } from "@website-to-agent/auth";
import { countEvent, logEvent } from "@website-to-agent/observability";

/** Routes under these prefixes need an authenticated tenant context. */
const PROTECTED = [
  "/workflows",
  "/connections",
  "/executions",
  "/mcp-keys",
  "/metrics",
  "/audit-events",
  "/inspections",
  "/me",
  "/mcp-check",
];

export function registerAuth(app: FastifyInstance, db: DatabaseSync): void {
  app.addHook("preHandler", async (req, reply) => {
    const path = req.url.split("?")[0];
    if (!PROTECTED.some((p) => path === p || path.startsWith(`${p}/`))) return;
    const auth = resolveAuth(db, req.headers as Record<string, unknown>);
    if (!auth) {
      countEvent("auth.failure", "global");
      logEvent("auth.failure", { url: path });
      return reply.code(401).send({ ok: false, error: "unauthorized" });
    }
    (req as unknown as { auth: AuthContext }).auth = auth;
  });
}

export function authOf(req: FastifyRequest): AuthContext {
  return (req as unknown as { auth: AuthContext }).auth;
}

export function actor(req: FastifyRequest): string {
  return actorOf(authOf(req));
}

/** Sends 403 and returns false when the caller's role is below `required`. */
export function requireRole(req: FastifyRequest, reply: FastifyReply, required: KeyRole): boolean {
  if (canPerform(authOf(req).role, required)) return true;
  void reply.code(403).send({ ok: false, error: "forbidden" });
  return false;
}

function describeIssue(issue: z.ZodIssue): string {
  const where = issue.path.length ? `${issue.path.join(".")}: ` : "";
  if (issue.code === "unrecognized_keys") return `${where}unknown field ${issue.keys.join(", ")}`;
  return `${where}${issue.message}`;
}

/**
 * Parse request data with Zod. On failure sends 400 `{ ok:false, error, issues }`
 * and returns undefined, so handlers do `const body = parse(...); if (!body) return reply;`.
 */
export function parse<T extends z.ZodTypeAny>(
  schema: T,
  value: unknown,
  reply: FastifyReply,
  label: "body" | "params" | "query"
): z.infer<T> | undefined {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  void reply.code(400).send({
    ok: false,
    error: `invalid ${label}: ${describeIssue(parsed.error.issues[0])}`.slice(0, 300),
    issues: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path, message: i.message })),
  });
  return undefined;
}

/** `:id` route params: opaque ids (UUIDs today), bounded. */
export const idParams = z.object({ id: z.string().min(1).max(64) }).strict();

/** Bodies of action routes that take no data: absent or `{}` only. */
export const emptyBody = z.object({}).strict().optional();
