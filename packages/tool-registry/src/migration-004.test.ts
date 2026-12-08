import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { listApprovedTools, resolveTool } from "./index.js";

// P7-5: migration 004 on a database created by the pre-audit code (migrations 001-003 only).

const migrations = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "database", "migrations");

function def(name: string, version: number): string {
  return JSON.stringify({
    name,
    version,
    risk: "read_only",
    inputs: {},
    preconditions: [],
    steps: [{ navigate: "/students" }],
    output: { type: "object", fields: ["x"] },
  });
}

let dir: string;
let db: DatabaseSync;

function preAuditDatabase(): DatabaseSync {
  const d = openDatabase(join(dir, "old.db"));
  d.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));"
  );
  for (const f of ["001_init.sql", "002_idempotency.sql", "003_keys.sql"]) {
    d.exec(readFileSync(join(migrations, f), "utf-8"));
    d.prepare("INSERT INTO schema_migrations (filename) VALUES (?)").run(f);
  }
  return d;
}

function seed(d: DatabaseSync, name: string, status: string, versions: number, approveAudit: boolean): void {
  d.prepare("INSERT OR IGNORE INTO tenants (id, name) VALUES ('t', 't')").run();
  d.prepare("INSERT INTO website_connections (id, tenant_id, base_url, status) VALUES (?, 't', 'http://localhost:4100', 'active')").run(
    `c_${name}`
  );
  d.prepare("INSERT INTO workflows (id, tenant_id, connection_id, stable_name, status) VALUES (?, 't', ?, ?, ?)").run(
    `w_${name}`,
    `c_${name}`,
    name,
    status
  );
  for (let v = 1; v <= versions; v++) {
    d.prepare(
      "INSERT INTO workflow_versions (id, workflow_id, tenant_id, version, definition) VALUES (?, ?, 't', ?, ?)"
    ).run(`v_${name}_${v}`, `w_${name}`, v, def(name, v));
  }
  if (approveAudit) {
    d.prepare("INSERT INTO audit_events (id, tenant_id, actor, action, target) VALUES (?, 't', 't', 'workflow.approve', ?)").run(
      `a_${name}`,
      `w_${name}`
    );
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-m004-"));
  db = preAuditDatabase();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("migration 004 on a pre-audit database", () => {
  it("backfills version status and keeps approved workflows callable", () => {
    seed(db, "approved_two", "approved", 2, true);
    seed(db, "proposed_one", "proposed", 1, false);
    seed(db, "rejected_one", "rejected", 1, false);
    seed(db, "disabled_was_approved", "disabled", 1, true);
    seed(db, "disabled_never_approved", "disabled", 1, false);
    seed(db, "draft_none", "draft", 0, false);

    runMigrations(db);

    const rows = db
      .prepare(
        "SELECT w.stable_name AS name, v.version, v.status, v.approved_by AS approvedBy, v.approved_at AS approvedAt FROM workflow_versions v JOIN workflows w ON w.id = v.workflow_id ORDER BY name, version"
      )
      .all() as { name: string; version: number; status: string; approvedBy: string | null; approvedAt: string | null }[];
    expect(rows.map((r) => [r.name, r.version, r.status])).toEqual([
      ["approved_two", 1, "rejected"],
      ["approved_two", 2, "approved"],
      ["disabled_never_approved", 1, "proposed"],
      ["disabled_was_approved", 1, "approved"],
      ["proposed_one", 1, "proposed"],
      ["rejected_one", 1, "rejected"],
    ]);
    for (const r of rows.filter((x) => x.status === "approved")) {
      expect(r.approvedBy).toBe("t");
      expect(r.approvedAt).toBeTruthy();
    }

    expect(listApprovedTools(db, "t").map((t) => [t.name, t.version])).toEqual([["approved_two", 2]]);
    expect(resolveTool(db, "t", "approved_two")?.version).toBe(2);
    expect(resolveTool(db, "t", "disabled_was_approved")).toBeNull();
    expect(resolveTool(db, "t", "proposed_one")).toBeNull();
  });

  it("is idempotent and leaves a fresh database consistent", () => {
    runMigrations(db);
    runMigrations(db);
    const applied = db.prepare("SELECT filename FROM schema_migrations ORDER BY filename").all() as { filename: string }[];
    expect(applied.map((r) => r.filename)).toContain("004_version_lifecycle.sql");
  });
});
