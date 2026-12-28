import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { canPerform, type KeyRole } from "@website-to-agent/auth";
import { EncryptionUnavailable, signInFor, SignInMissing } from "@website-to-agent/connections";
import type { TenantLimiter } from "@website-to-agent/rate-limit";
import { redactDeep, redactError } from "@website-to-agent/secrets";
import { countEvent, logEvent } from "@website-to-agent/observability";
import { buildInputShape, findExecutionTarget } from "@website-to-agent/tool-registry";
import type { WorkflowDefinition } from "@website-to-agent/workflow-engine/schema.js";
import {
  runWorkflow,
  type ExecutionResult,
  type ExecutionStatus,
  type RunOptions,
} from "@website-to-agent/workflow-engine/runner.js";

/**
 * The one execution path for every channel (REST API and MCP).
 *
 * Order of checks: role (operator+) -> workflow exists in the caller's tenant ->
 * workflow not disabled -> an approved version exists -> website approved and active ->
 * inputs valid -> idempotent replay -> rate limit -> run. A run always writes an
 * execution_runs row and an audit event, and its error text is redacted.
 */

export type Channel = "api" | "mcp";

export interface Caller {
  tenantId: string;
  role: KeyRole;
  /** Audit actor, e.g. `key:<id>` (see actorOf in @website-to-agent/auth). */
  actor: string;
}

export type ExecutionTargetRef = { workflowId: string } | { toolName: string };

export interface ExecuteRequest {
  caller: Caller;
  target: ExecutionTargetRef;
  inputs: unknown;
  idempotencyKey?: string | null;
  channel: Channel;
}

export type RefusalCode =
  | "forbidden"
  | "not_found"
  | "workflow_disabled"
  | "needs_approval"
  | "connection_pending"
  | "connection_disabled"
  | "invalid_input"
  | "rate_limited";

const HTTP_STATUS: Record<RefusalCode, 400 | 403 | 404 | 409 | 429> = {
  forbidden: 403,
  not_found: 404,
  workflow_disabled: 409,
  needs_approval: 409,
  connection_pending: 409,
  connection_disabled: 409,
  invalid_input: 400,
  rate_limited: 429,
};

export interface Refusal {
  kind: "refused";
  code: RefusalCode;
  httpStatus: 400 | 403 | 404 | 409 | 429;
  error: string;
  retryAfterSec?: number;
}

export interface Replay {
  kind: "duplicate";
  executionId: string;
  status: string;
  version: number;
}

export interface Ran {
  kind: "ran";
  executionId: string;
  status: ExecutionStatus;
  version: number;
  extracted?: Record<string, unknown>;
  error?: string;
  durationMs: number;
}

export type ExecuteOutcome = Refusal | Replay | Ran;

export interface ExecutionServiceOptions {
  limiter: TenantLimiter;
  /** Overall budget per run; defaults to EXEC_TIMEOUT_MS or 30 s. */
  timeoutMs?: number;
  /** Injected for tests; defaults to the Playwright runner. */
  runner?: (opts: RunOptions) => Promise<ExecutionResult>;
}

export interface ExecutionService {
  execute(req: ExecuteRequest): Promise<ExecuteOutcome>;
}

function refuse(code: RefusalCode, error: string, retryAfterSec?: number): Refusal {
  return { kind: "refused", code, httpStatus: HTTP_STATUS[code], error, ...(retryAfterSec ? { retryAfterSec } : {}) };
}

function timeoutFromEnv(): number {
  const raw = Number(process.env.EXEC_TIMEOUT_MS ?? "30000");
  return Number.isFinite(raw) ? Math.max(1000, raw) : 30000;
}

function validateInputs(definition: WorkflowDefinition, raw: unknown): { ok: true; inputs: Record<string, string> } | { ok: false; error: string } {
  const schema = z.object(buildInputShape(definition)).strict();
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path.length ? `${issue.path.join(".")}: ` : "";
    const message = issue.code === "unrecognized_keys" ? `unknown input ${issue.keys.join(", ")}` : issue.message;
    return { ok: false, error: `invalid input: ${where}${message}`.slice(0, 200) };
  }
  const inputs: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed.data)) {
    if (typeof v === "string") inputs[k] = v;
  }
  return { ok: true, inputs };
}

/** Largest stored result per run. Bigger tables keep their first rows and a `truncated` flag. */
export const MAX_RESULT_BYTES = 64 * 1024;

/** Redacted, size-capped JSON for execution_runs.result_json (null when there is nothing to store). */
export function storedResult(extracted: Record<string, unknown> | undefined): string | null {
  if (!extracted) return null;
  const safe = redactDeep(extracted) as Record<string, unknown>;
  const fits = (json: string) => Buffer.byteLength(json, "utf8") <= MAX_RESULT_BYTES;
  const full = JSON.stringify(safe);
  if (fits(full)) return full;
  let rows = Array.isArray(safe.rows) ? safe.rows : [];
  while (rows.length > 0) {
    rows = rows.slice(0, Math.floor(rows.length / 2));
    const json = JSON.stringify({ ...safe, rows, truncated: true });
    if (fits(json)) return json;
  }
  return JSON.stringify({ rows: [], truncated: true });
}

export function createExecutionService(db: DatabaseSync, options: ExecutionServiceOptions): ExecutionService {
  const runner = options.runner ?? runWorkflow;

  async function execute(req: ExecuteRequest): Promise<ExecuteOutcome> {
    const { caller, channel } = req;
    const tenantId = caller.tenantId;
    if (!canPerform(caller.role, "operator")) return refuse("forbidden", "forbidden");

    const target = findExecutionTarget(db, tenantId, req.target);
    if (!target) return refuse("not_found", "workflow not found");
    if (target.workflowStatus === "disabled") return refuse("workflow_disabled", "workflow_disabled");
    if (!target.versionId || target.version === null || !target.definition) {
      return refuse("needs_approval", "needs_approval");
    }
    if (target.connectionStatus === "pending") return refuse("connection_pending", "connection_pending");
    if (target.connectionStatus !== "active") return refuse("connection_disabled", "connection_disabled");

    const definition = target.definition as unknown as WorkflowDefinition;
    const checked = validateInputs(definition, req.inputs);
    if (!checked.ok) return refuse("invalid_input", checked.error);

    const idem = req.idempotencyKey ? req.idempotencyKey.slice(0, 64) : null;
    if (idem) {
      const existing = db
        .prepare(
          "SELECT id, status FROM execution_runs WHERE tenant_id = ? AND workflow_version_id = ? AND idempotency_key = ?"
        )
        .get(tenantId, target.versionId, idem) as { id: string; status: string } | undefined;
      if (existing) {
        return { kind: "duplicate", executionId: existing.id, status: existing.status, version: target.version };
      }
    }

    const limitKey = `exec:${tenantId}`;
    const gate = options.limiter.begin(limitKey);
    if (!gate.allowed) {
      countEvent("rate_limited", tenantId);
      logEvent("rate_limited", { tenantId, channel, retryAfterSec: gate.retryAfterSec });
      return refuse("rate_limited", "rate_limited", gate.retryAfterSec);
    }

    try {
      const executionId = randomUUID();
      db.prepare(
        "INSERT INTO execution_runs (id, tenant_id, workflow_version_id, status, idempotency_key) VALUES (?, ?, ?, 'running', ?)"
      ).run(executionId, tenantId, target.versionId, idem);

      const started = Date.now();
      let result: ExecutionResult;
      try {
        result = await runner({
          baseUrl: target.baseUrl,
          definition,
          inputs: checked.inputs,
          signIn: definition.preconditions.includes("authenticated_session")
            ? signInFor(db, tenantId, target.connectionId, target.baseUrl)
            : null,
          timeoutMs: options.timeoutMs ?? timeoutFromEnv(),
        });
      } catch (err) {
        const durationMs = Date.now() - started;
        result =
          err instanceof SignInMissing || err instanceof EncryptionUnavailable
            ? { status: "blocked_for_auth", error: err.message, durationMs }
            : { status: "failed", error: `execution failed: ${redactError(err)}`, durationMs };
      }
      const durationMs = result.durationMs ?? Date.now() - started;

      const error = result.error ? redactError(result.error) : undefined;

      db.prepare(
        "UPDATE execution_runs SET status = ?, duration_ms = ?, result_json = ?, error = ? WHERE id = ? AND tenant_id = ?"
      ).run(
        result.status,
        durationMs,
        storedResult(result.extracted),
        error ?? null,
        executionId,
        tenantId
      );
      db.prepare(
        "INSERT INTO audit_events (id, tenant_id, actor, action, target) VALUES (?, ?, ?, 'execution.run', ?)"
      ).run(randomUUID(), tenantId, caller.actor, executionId);
      countEvent(result.status === "succeeded" ? "execution.succeeded" : "execution.failed", tenantId);
      logEvent("execution", {
        tenantId,
        channel,
        workflow: target.stableName,
        version: target.version,
        status: result.status,
        durationMs,
      });

      return {
        kind: "ran",
        executionId,
        status: result.status,
        version: target.version,
        extracted: result.extracted,
        error,
        durationMs,
      };
    } finally {
      options.limiter.end(limitKey);
    }
  }

  return { execute };
}
