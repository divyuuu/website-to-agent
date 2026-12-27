import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { limiterFromEnv } from "@website-to-agent/rate-limit";
import { createExecutionService, type ExecutionServiceOptions } from "@website-to-agent/execution";
import { actor, authOf, idParams, parse } from "./http.js";

/** Per-process execution limiter (the MCP server process has its own). */
export const executionLimiter = limiterFromEnv();

const executeBody = z
  .object({
    workflowId: z.string().min(1).max(64),
    inputs: z.record(z.unknown()).optional(),
    idempotencyKey: z.string().min(1).max(200).optional(),
  })
  .strict();

export function registerExecutionRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  options: Partial<ExecutionServiceOptions> = {}
): void {
  const service = createExecutionService(db, { limiter: executionLimiter, ...options });

  app.post("/executions", async (req, reply) => {
    const body = parse(executeBody, req.body, reply, "body");
    if (!body) return reply;
    const auth = authOf(req);
    const outcome = await service.execute({
      caller: { tenantId: auth.tenantId, role: auth.role, actor: actor(req) },
      target: { workflowId: body.workflowId },
      inputs: body.inputs ?? {},
      idempotencyKey: body.idempotencyKey ?? null,
      channel: "api",
    });

    if (outcome.kind === "refused") {
      if (outcome.retryAfterSec) reply.header("retry-after", String(outcome.retryAfterSec));
      return reply.code(outcome.httpStatus).send({
        ok: false,
        error: outcome.error,
        ...(outcome.retryAfterSec ? { retryAfterSec: outcome.retryAfterSec } : {}),
      });
    }
    if (outcome.kind === "duplicate") {
      return reply.send({
        ok: true,
        executionId: outcome.executionId,
        status: outcome.status,
        version: outcome.version,
        duplicate: true,
      });
    }
    return reply.send({
      ok: outcome.status === "succeeded",
      executionId: outcome.executionId,
      status: outcome.status,
      version: outcome.version,
      extracted: outcome.extracted,
      error: outcome.error,
      durationMs: outcome.durationMs,
    });
  });

  app.get("/executions/:id", async (req, reply) => {
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    const tenantId = authOf(req).tenantId;
    const row = db
      .prepare(
        "SELECT id, status, duration_ms AS durationMs FROM execution_runs WHERE id = ? AND tenant_id = ?"
      )
      .get(params.id, tenantId) as { id: string; status: string; durationMs: number } | undefined;
    if (!row) return reply.code(404).send({ ok: false, error: "execution not found" });
    return reply.send({ ok: true, execution: row });
  });
}
