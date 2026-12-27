import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { limiterFromEnv } from "@website-to-agent/rate-limit";
import { createExecutionService, type ExecutionServiceOptions } from "@website-to-agent/execution";
import { actor, authOf, idParams, parse } from "./http.js";
import { pageQuery, toPage } from "./paging.js";

/** Per-process execution limiter (the MCP server process has its own). */
export const executionLimiter = limiterFromEnv();

const executeBody = z
  .object({
    workflowId: z.string().min(1).max(64),
    inputs: z.record(z.unknown()).optional(),
    idempotencyKey: z.string().min(1).max(200).optional(),
  })
  .strict();

const listQuery = z
  .object({
    ...pageQuery,
    status: z.enum(["running", "succeeded", "failed", "timed_out", "blocked_for_auth"]).optional(),
    workflowId: z.string().min(1).max(64).optional(),
  })
  .strict();

const RUN_COLUMNS = `r.id, r.status, r.duration_ms AS durationMs, r.error, r.created_at AS createdAt,
  v.version, w.id AS workflowId, w.stable_name AS workflowName`;
const RUN_JOINS = `FROM execution_runs r
  LEFT JOIN workflow_versions v ON v.id = r.workflow_version_id AND v.tenant_id = r.tenant_id
  LEFT JOIN workflows w ON w.id = v.workflow_id AND w.tenant_id = r.tenant_id`;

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

  app.get("/executions", async (req, reply) => {
    const query = parse(listQuery, req.query, reply, "query");
    if (!query) return reply;
    const rows = db
      .prepare(
        `SELECT r.rowid AS seq, ${RUN_COLUMNS} ${RUN_JOINS}
         WHERE r.tenant_id = ? AND (? IS NULL OR r.status = ?) AND (? IS NULL OR w.id = ?) AND (? IS NULL OR r.rowid < ?)
         ORDER BY r.rowid DESC LIMIT ?`
      )
      .all(
        authOf(req).tenantId,
        query.status ?? null,
        query.status ?? null,
        query.workflowId ?? null,
        query.workflowId ?? null,
        query.before ?? null,
        query.before ?? null,
        query.limit + 1
      ) as { seq: number }[];
    const { items, nextBefore } = toPage(rows, query.limit);
    return { ok: true, executions: items, nextBefore };
  });

  app.get("/executions/:id", async (req, reply) => {
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    const row = db
      .prepare(`SELECT ${RUN_COLUMNS}, r.result_json AS resultJson ${RUN_JOINS} WHERE r.id = ? AND r.tenant_id = ?`)
      .get(params.id, authOf(req).tenantId) as ({ resultJson: string | null } & Record<string, unknown>) | undefined;
    if (!row) return reply.code(404).send({ ok: false, error: "execution not found" });
    const { resultJson, ...execution } = row;
    return { ok: true, execution: { ...execution, result: resultJson ? (JSON.parse(resultJson) as unknown) : null } };
  });
}
