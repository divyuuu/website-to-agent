import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_DATABASE_PATH, resolveFromRepoRoot } from "@website-to-agent/config";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * The single database file used by the API, the MCP server and the scripts.
 * A relative DATABASE_PATH is resolved against the repo root, never the cwd.
 */
export function databasePathFromEnv(): string {
  return resolveFromRepoRoot(process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH);
}

const BUSY_TIMEOUT_MS = 5000;
const SQLITE_BUSY = 5;

/**
 * SQLite can answer "database is locked" at once, without the busy timeout, when several processes
 * switch a new file to the write-ahead log at the same time. So this step has its own retry.
 */
function useWriteAheadLog(db: DatabaseSync): void {
  const giveUpAt = Date.now() + BUSY_TIMEOUT_MS;
  for (;;) {
    try {
      db.exec("PRAGMA journal_mode = WAL;");
      return;
    } catch (err) {
      const busy = ((err as { errcode?: number }).errcode ?? 0) % 256 === SQLITE_BUSY;
      if (!busy || Date.now() > giveUpAt) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // The API, the MCP server and the scripts share this file: wait for each other instead of failing.
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
  useWriteAheadLog(db);
  db.exec("PRAGMA foreign_keys = ON;");
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));"
  );
  const isApplied = db.prepare("SELECT 1 FROM schema_migrations WHERE filename = ?");
  const dir = join(here, "..", "migrations");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const f of files) {
    if (isApplied.get(f)) continue;
    // Each migration and its bookkeeping row commit together, or not at all.
    db.exec("BEGIN IMMEDIATE");
    try {
      if (isApplied.get(f)) {
        // Another process applied it while this one was waiting for the lock.
      } else if (f === "002_idempotency.sql") {
        const cols = db.prepare("PRAGMA table_info(execution_runs)").all() as {
          name: string;
        }[];
        if (!cols.some((c) => c.name === "idempotency_key")) {
          db.exec("ALTER TABLE execution_runs ADD COLUMN idempotency_key TEXT;");
        }
        db.exec(
          "CREATE UNIQUE INDEX IF NOT EXISTS idx_runs_idem ON execution_runs(tenant_id, workflow_version_id, idempotency_key);"
        );
      } else {
        db.exec(readFileSync(join(dir, f), "utf-8"));
      }
      db.prepare("INSERT OR IGNORE INTO schema_migrations (filename) VALUES (?)").run(f);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`migration ${f} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** Marks runs that a stopped server left as "running", so they do not look active forever. */
export function closeInterruptedRuns(db: DatabaseSync): number {
  return Number(
    db.prepare("UPDATE execution_runs SET status = 'failed', error = 'the server stopped during this run' WHERE status = 'running' AND created_at < datetime('now', '-1 hour')").run().changes
  );
}

/** Deletes runs and inspections older than `days`. Audit events are never deleted. */
export function deleteOldHistory(db: DatabaseSync, days: number): { executions: number; inspections: number; aiDrafts: number } {
  if (!Number.isInteger(days) || days < 1) throw new Error("retention days must be a whole number of at least 1");
  const age = `-${days} days`;
  return {
    executions: Number(db.prepare("DELETE FROM execution_runs WHERE created_at < datetime('now', ?)").run(age).changes),
    aiDrafts: Number(db.prepare("DELETE FROM ai_drafts WHERE created_at < datetime('now', ?)").run(age).changes),
    inspections: Number(db.prepare("DELETE FROM inspections WHERE created_at < datetime('now', ?)").run(age).changes),
  };
}

export function countByTenant(
  db: DatabaseSync,
  table: string,
  tenantId: string
): number {
  const allowed = new Set([
    "website_connections",
    "workflows",
    "workflow_versions",
    "execution_runs",
    "audit_events",
  ]);
  if (!allowed.has(table)) throw new Error("Invalid table");
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE tenant_id = ?`)
    .get(tenantId) as { n: number };
  return row.n;
}

export { backupDatabase, restoreDatabase } from "./backup.js";
