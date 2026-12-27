import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { listApprovedTools, resolveTool, buildInputShape, findExecutionTarget } from "./index.js";

let dir: string;
let db: DatabaseSync;

function definition(stableName: string, version: number) {
  return JSON.stringify({
    name: stableName,
    version,
    risk: "read_only",
    inputs: { student_id: { type: "string", required: true, maxLength: 40 } },
    preconditions: [],
    steps: [{ navigate: "/students" }],
    output: { type: "object", fields: ["student_id"] },
  });
}

function addVersion(tenant: string, wf: string, version: number, status: string, name = "search_students"): void {
  db.prepare(
    "INSERT INTO workflow_versions (id, workflow_id, tenant_id, version, definition, status) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(randomUUID(), wf, tenant, version, definition(name, version), status);
}

function seed(tenant: string, stableName: string, status: string, version: number): { conn: string; wf: string } {
  db.prepare("INSERT OR IGNORE INTO tenants (id, name) VALUES (?, ?)").run(tenant, tenant);
  const conn = randomUUID();
  db.prepare(
    "INSERT INTO website_connections (id, tenant_id, base_url, status) VALUES (?, ?, ?, 'active')"
  ).run(conn, tenant, "http://localhost:4100");
  const wf = randomUUID();
  db.prepare(
    "INSERT INTO workflows (id, tenant_id, connection_id, stable_name, status) VALUES (?, ?, ?, ?, ?)"
  ).run(wf, tenant, conn, stableName, status);
  addVersion(tenant, wf, version, status === "approved" ? "approved" : "proposed", stableName);
  return { conn, wf };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-reg-"));
  db = openDatabase(join(dir, "reg.db"));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("tool registry", () => {
  it("lists only approved tools for the tenant", () => {
    seed("t_a", "search_students", "approved", 1);
    seed("t_a", "draft_tool", "draft", 1);
    seed("t_b", "other_tool", "approved", 1);
    const tools = listApprovedTools(db, "t_a");
    expect(tools.map((t) => t.name)).toEqual(["search_students"]);
    expect(tools[0].description).toContain("search_students");
  });

  it("keeps serving the approved version while a newer one is only proposed", () => {
    const { wf } = seed("t_a", "search_students", "approved", 1);
    expect(resolveTool(db, "t_a", "search_students")?.version).toBe(1);
    addVersion("t_a", wf, 2, "proposed");
    expect(resolveTool(db, "t_a", "search_students")?.version).toBe(1);
    expect(listApprovedTools(db, "t_a")[0].version).toBe(1);
    db.prepare("UPDATE workflow_versions SET status = 'approved' WHERE workflow_id = ? AND version = 2").run(wf);
    expect(resolveTool(db, "t_a", "search_students")?.version).toBe(2);
  });

  it("hides tools whose connection or workflow is disabled (B2)", () => {
    const a = seed("t_a", "conn_off", "approved", 1);
    const b = seed("t_a", "wf_off", "approved", 1);
    seed("t_a", "still_on", "approved", 1);
    db.prepare("UPDATE website_connections SET status = 'disabled' WHERE id = ?").run(a.conn);
    db.prepare("UPDATE workflows SET status = 'disabled' WHERE id = ?").run(b.wf);
    expect(listApprovedTools(db, "t_a").map((t) => t.name)).toEqual(["still_on"]);
    expect(resolveTool(db, "t_a", "conn_off")).toBeNull();
    expect(resolveTool(db, "t_a", "wf_off")).toBeNull();
    const target = findExecutionTarget(db, "t_a", { toolName: "conn_off" });
    expect(target?.connectionStatus).toBe("disabled");
    expect(target?.version).toBe(1);
  });

  it("scopes target lookups to the tenant", () => {
    const { wf } = seed("t_a", "search_students", "approved", 1);
    expect(findExecutionTarget(db, "t_a", { workflowId: wf })?.stableName).toBe("search_students");
    expect(findExecutionTarget(db, "t_b", { workflowId: wf })).toBeNull();
    expect(findExecutionTarget(db, "t_b", { toolName: "search_students" })).toBeNull();
  });

  it("builds a bounded input shape with optional inputs", () => {
    const shape = buildInputShape({
      inputs: { student_id: { maxLength: 40, required: true }, note: { maxLength: 500, required: false } },
    });
    expect(Object.keys(shape)).toEqual(["student_id", "note"]);
    expect(shape.student_id.safeParse("x".repeat(41)).success).toBe(false);
    expect(shape.note.safeParse(undefined).success).toBe(true);
    expect(shape.note.safeParse("x".repeat(201)).success).toBe(false);
    expect(shape.student_id.safeParse(123).success).toBe(false);
  });
});
