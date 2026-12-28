import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { closeInterruptedRuns, deleteOldHistory, openDatabase, runMigrations } from "./index.js";

let dir: string;
let db: DatabaseSync;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-ret-"));
  db = openDatabase(join(dir, "ret.db"));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("retention", () => {
  it("deletes old runs, inspections and AI drafts, keeps recent ones and every audit event", () => {
    db.exec(`
      INSERT INTO tenants (id, name) VALUES ('t', 't');
      INSERT INTO website_connections (id, tenant_id, base_url) VALUES ('c', 't', 'http://127.0.0.1:9');
      INSERT INTO execution_runs (id, tenant_id, status, created_at) VALUES
        ('old', 't', 'succeeded', datetime('now', '-100 days')), ('new', 't', 'succeeded', datetime('now', '-10 days'));
      INSERT INTO inspections (id, tenant_id, connection_id, path, created_at) VALUES
        ('old', 't', 'c', '/', datetime('now', '-100 days')), ('new', 't', 'c', '/', datetime('now', '-10 days'));
      INSERT INTO ai_drafts (id, tenant_id, inspection_id, actor, task, provider, model, prompt_version, created_at) VALUES
        ('old', 't', 'old', 'k', 'x', 'p', 'm', 'v', datetime('now', '-100 days')), ('new', 't', 'old', 'k', 'x', 'p', 'm', 'v', datetime('now', '-10 days'));
      INSERT INTO audit_events (id, tenant_id, actor, action, target, created_at) VALUES
        ('a', 't', 't', 'x', 'y', datetime('now', '-100 days'));
    `);
    expect(deleteOldHistory(db, 90)).toEqual({ executions: 1, inspections: 1, aiDrafts: 1 });
    const ids = (table: string) => db.prepare(`SELECT id FROM ${table}`).all().map((r) => r.id);
    expect(ids("execution_runs")).toEqual(["new"]);
    expect(ids("inspections")).toEqual(["new"]);
    expect(ids("ai_drafts")).toEqual(["new"]);
    expect(ids("audit_events")).toEqual(["a"]);
  });

  it("closes only runs that a stopped server left open", () => {
    db.exec(`
      INSERT INTO tenants (id, name) VALUES ('t', 't');
      INSERT INTO execution_runs (id, tenant_id, status, created_at) VALUES
        ('left', 't', 'running', datetime('now', '-2 hours')), ('active', 't', 'running', datetime('now', '-1 minute')),
        ('done', 't', 'succeeded', datetime('now', '-2 hours'));
    `);
    expect(closeInterruptedRuns(db)).toBe(1);
    expect(db.prepare("SELECT id, status, error FROM execution_runs ORDER BY id").all().map((r) => ({ ...r }))).toEqual([
      { id: "active", status: "running", error: null },
      { id: "done", status: "succeeded", error: null },
      { id: "left", status: "failed", error: "the server stopped during this run" },
    ]);
  });

  it("refuses a retention period that is not a whole number of days", () => {
    for (const days of [Number.NaN, 0, -5, 1.5]) expect(() => deleteOldHistory(db, days)).toThrow(/whole number/);
  });
});
