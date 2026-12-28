import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { saveSignIn } from "@website-to-agent/connections";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { TenantLimiter } from "@website-to-agent/rate-limit";
import type { ExecutionResult, RunOptions } from "@website-to-agent/workflow-engine/runner.js";
import { createExecutionService, MAX_RESULT_BYTES, storedResult, type Caller, type ExecutionService } from "./index.js";

const definition = {
  name: "search_students",
  version: 1,
  risk: "read_only",
  inputs: { student_id: { type: "string", required: true, maxLength: 10 } },
  preconditions: [],
  steps: [{ navigate: "/students" }],
  output: { type: "object", fields: ["student_id"] },
};

const operator: Caller = { tenantId: "t_a", role: "operator", actor: "key:op" };
const ok = { student_id: "STU-001" };

let dir: string;
let db: DatabaseSync;
let limiter: TenantLimiter;
let calls: RunOptions[];
let nextResult: ExecutionResult | Error;
let service: ExecutionService;

function seed(opts: { workflowStatus?: string; versionStatus?: string; connectionStatus?: string } = {}): string {
  db.prepare("INSERT OR IGNORE INTO tenants (id, name) VALUES ('t_a', 't_a')").run();
  db.prepare("INSERT INTO website_connections (id, tenant_id, base_url, status) VALUES ('c1', 't_a', 'http://127.0.0.1:9', ?)").run(
    opts.connectionStatus ?? "active"
  );
  db.prepare("INSERT INTO workflows (id, tenant_id, connection_id, stable_name, status) VALUES ('w1', 't_a', 'c1', 'search_students', ?)").run(
    opts.workflowStatus ?? "approved"
  );
  db.prepare(
    "INSERT INTO workflow_versions (id, workflow_id, tenant_id, version, definition, status) VALUES ('v1', 'w1', 't_a', 1, ?, ?)"
  ).run(JSON.stringify(definition), opts.versionStatus ?? "approved");
  return "w1";
}

function rows(sql: string): unknown[] {
  return db.prepare(sql).all();
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-exec-svc-"));
  db = openDatabase(join(dir, "svc.db"));
  runMigrations(db);
  limiter = new TenantLimiter({ maxPerMin: 30, maxConcurrent: 1 });
  calls = [];
  nextResult = { status: "succeeded", extracted: { fields: ["student_id"], rows: [["STU-001"]] }, durationMs: 5 };
  service = createExecutionService(db, {
    limiter,
    timeoutMs: 5000,
    runner: async (opts) => {
      calls.push(opts);
      if (nextResult instanceof Error) throw nextResult;
      return nextResult;
    },
  });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("execution service guards", () => {
  it("refuses viewers before touching anything", async () => {
    seed();
    const out = await service.execute({
      caller: { ...operator, role: "viewer" },
      target: { workflowId: "w1" },
      inputs: ok,
      channel: "mcp",
    });
    expect(out).toMatchObject({ kind: "refused", code: "forbidden", httpStatus: 403 });
    expect(calls).toHaveLength(0);
  });

  it("returns 404 for unknown and cross-tenant workflows", async () => {
    seed();
    expect(await service.execute({ caller: operator, target: { workflowId: "nope" }, inputs: ok, channel: "api" })).toMatchObject({
      code: "not_found",
      httpStatus: 404,
    });
    const other: Caller = { tenantId: "t_b", role: "owner", actor: "key:b" };
    expect(await service.execute({ caller: other, target: { toolName: "search_students" }, inputs: ok, channel: "mcp" })).toMatchObject({
      code: "not_found",
    });
  });

  it("fails closed on a disabled workflow, a missing approval and a disabled connection", async () => {
    seed({ workflowStatus: "disabled" });
    expect(await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" })).toMatchObject({
      code: "workflow_disabled",
      httpStatus: 409,
    });
    db.prepare("UPDATE workflows SET status = 'proposed'").run();
    db.prepare("UPDATE workflow_versions SET status = 'proposed'").run();
    expect(await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" })).toMatchObject({
      code: "needs_approval",
    });
    db.prepare("UPDATE workflows SET status = 'approved'").run();
    db.prepare("UPDATE workflow_versions SET status = 'approved'").run();
    db.prepare("UPDATE website_connections SET status = 'disabled'").run();
    expect(await service.execute({ caller: operator, target: { toolName: "search_students" }, inputs: ok, channel: "mcp" })).toMatchObject({
      code: "connection_disabled",
      httpStatus: 409,
    });
    db.prepare("UPDATE website_connections SET status = 'pending'").run();
    expect(await service.execute({ caller: operator, target: { toolName: "search_students" }, inputs: ok, channel: "mcp" })).toMatchObject({
      code: "connection_pending",
      httpStatus: 409,
    });
    expect(calls).toHaveLength(0);
  });

  it("opens saved sign-in details only for workflows that sign in, and audits runs that lack them", async () => {
    seed();
    const go = () => service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" });
    await go();
    expect(calls[0].signIn).toBeNull();
    db.prepare("UPDATE workflow_versions SET definition = ?").run(JSON.stringify({ ...definition, preconditions: ["authenticated_session"] }));
    await go();
    expect(calls[1].signIn).toMatchObject({ username: "demo" });
    db.prepare("UPDATE website_connections SET base_url = 'https://quotes.toscrape.com'").run();
    expect(await go()).toMatchObject({ kind: "ran", status: "blocked_for_auth", error: expect.stringContaining("needs sign-in details") });
    vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 5).toString("base64"));
    saveSignIn(db, "t_a", "c1", { path: "/login", username: "u", password: "p" }, "key:owner");
    await go();
    expect(calls[2].signIn).toEqual({ path: "/login", username: "u", password: "p" });
    vi.unstubAllEnvs();
    expect(rows("SELECT status FROM execution_runs")).toHaveLength(4);
    expect(rows("SELECT id FROM audit_events WHERE action = 'execution.run'")).toHaveLength(4);
  });

  it("validates inputs against the approved definition", async () => {
    seed();
    for (const inputs of [{ student_id: 1 }, { student_id: "x".repeat(11) }, {}, { student_id: "a", other: "b" }, "nope"]) {
      const out = await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs, channel: "api" });
      expect(out).toMatchObject({ kind: "refused", code: "invalid_input", httpStatus: 400 });
    }
    expect(calls).toHaveLength(0);
  });

  it("releases the concurrency slot on every path (B1)", async () => {
    seed();
    for (let i = 0; i < 3; i++) {
      await service.execute({ caller: operator, target: { workflowId: "missing" }, inputs: ok, channel: "api" });
      await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: { student_id: 5 }, channel: "api" });
      await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" });
      nextResult = new Error("browser crashed");
      await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" });
      nextResult = { status: "succeeded", durationMs: 1 };
    }
    expect(limiter.check("exec:t_a").allowed).toBe(true);
  });

  it("answers rate_limited with retryAfterSec when the budget is used up", async () => {
    seed();
    limiter.configure({ maxPerMin: 1, maxConcurrent: 5 });
    await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" });
    const out = await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" });
    expect(out).toMatchObject({ kind: "refused", code: "rate_limited", httpStatus: 429 });
    expect(out.kind === "refused" && out.retryAfterSec).toBeGreaterThan(0);
  });
});

describe("execution service records", () => {
  it("writes one execution row and one audit event per run, with the caller as actor", async () => {
    seed();
    const out = await service.execute({ caller: operator, target: { toolName: "search_students" }, inputs: ok, channel: "mcp" });
    expect(out).toMatchObject({ kind: "ran", status: "succeeded", version: 1 });
    const id = out.kind === "ran" ? out.executionId : "";
    expect(rows("SELECT id, tenant_id AS t, workflow_version_id AS v, status FROM execution_runs")).toEqual([
      { id, t: "t_a", v: "v1", status: "succeeded" },
    ]);
    expect(rows("SELECT tenant_id AS t, actor, action, target FROM audit_events")).toEqual([
      { t: "t_a", actor: "key:op", action: "execution.run", target: id },
    ]);
    expect(calls[0]).toMatchObject({ baseUrl: "http://127.0.0.1:9", inputs: ok, timeoutMs: 5000 });
  });

  it("redacts runner errors and records crashes as failed runs", async () => {
    seed();
    nextResult = { status: "failed", error: "assertion failed: w2a_0123456789abcdef0123456789abcdef", durationMs: 3 };
    const failed = await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "mcp" });
    expect(failed.kind === "ran" && failed.error).toBe("assertion failed: [redacted]");
    nextResult = new Error("launch failed password=hunter2");
    const crashed = await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" });
    expect(crashed).toMatchObject({ kind: "ran", status: "failed" });
    expect(crashed.kind === "ran" && crashed.error).not.toContain("hunter2");
    expect(rows("SELECT status FROM execution_runs ORDER BY created_at")).toHaveLength(2);
    expect(rows("SELECT id FROM audit_events WHERE action = 'execution.run'")).toHaveLength(2);
  });

  it("replays an idempotent request without running again", async () => {
    seed();
    const first = await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api", idempotencyKey: "k1" });
    const second = await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api", idempotencyKey: "k1" });
    expect(second).toEqual({
      kind: "duplicate",
      executionId: first.kind === "ran" ? first.executionId : "",
      status: "succeeded",
      version: 1,
    });
    expect(calls).toHaveLength(1);
  });
});

describe("stored results (dashboard history)", () => {
  const stored = () => rows("SELECT status, result_json, error FROM execution_runs")[0] as {
    status: string;
    result_json: string | null;
    error: string | null;
  };

  it("keeps the extracted rows, with secrets redacted and valid JSON", async () => {
    seed();
    nextResult = {
      status: "succeeded",
      extracted: { fields: ["note"], rows: [{ note: "password=hunter2" }, { note: 'say "hi", w2a_abcdef0123456789' }] },
      durationMs: 5,
    };
    await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "api" });
    expect(JSON.parse(stored().result_json ?? "")).toEqual({
      fields: ["note"],
      rows: [{ note: "[redacted]" }, { note: 'say "hi", [redacted]' }],
    });
    expect(stored().error).toBeNull();
  });

  it("keeps the redacted error of a failed run", async () => {
    seed();
    nextResult = { status: "failed", error: "step failed with key w2a_abcdef0123456789", durationMs: 5 };
    await service.execute({ caller: operator, target: { workflowId: "w1" }, inputs: ok, channel: "mcp" });
    expect(stored()).toEqual({ status: "failed", result_json: null, error: "step failed with key [redacted]" });
  });

  it("caps large results and says so", () => {
    const big = { fields: ["t"], rows: Array.from({ length: 5000 }, (_, i) => ({ t: `row ${i} ${"é".repeat(40)}` })) };
    const json = storedResult(big) ?? "";
    expect(Buffer.byteLength(json)).toBeLessThanOrEqual(MAX_RESULT_BYTES);
    const parsed = JSON.parse(json);
    expect(parsed.truncated).toBe(true);
    expect(parsed.rows[0].t).toContain("row 0");
    expect(JSON.parse(storedResult({ rows: [{ t: "x".repeat(MAX_RESULT_BYTES * 2) }] }) ?? "")).toEqual({ rows: [], truncated: true });
    expect(storedResult(undefined)).toBeNull();
  });
});
