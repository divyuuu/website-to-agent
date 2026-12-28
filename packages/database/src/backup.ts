import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const NAME = /^app-(\d{4}-\d\d-\d\d)\.db$/;

/** Throws unless the file is a complete SQLite database of this application. */
function assertHealthy(file: string): void {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const { integrity_check: result } = db.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
    if (result !== "ok") throw new Error(`integrity check failed: ${result}`);
    db.prepare("SELECT COUNT(*) FROM schema_migrations").get();
  } catch (err) {
    throw new Error(`${file} is not a usable backup: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    db.close();
  }
}

/**
 * Writes a checked copy to `<dir>/app-<date>.db` while the services keep running, and deletes
 * copies older than `keepDays`. Copying the file itself would miss data that is still in the
 * write-ahead log; VACUUM INTO does not.
 */
export function backupDatabase(db: DatabaseSync, dir: string, keepDays: number, now = new Date()): { file: string; deleted: string[] } {
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new Error("BACKUP_KEEP_DAYS must be a whole number of at least 1");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `app-${now.toISOString().slice(0, 10)}.db`);
  const partial = `${file}.partial`;
  rmSync(partial, { force: true });
  db.prepare("VACUUM INTO ?").run(partial);
  assertHealthy(partial);
  renameSync(partial, file);
  const oldest = new Date(now.getTime() - keepDays * 86_400_000).toISOString().slice(0, 10);
  const deleted = readdirSync(dir).filter((name) => (NAME.exec(name)?.[1] ?? oldest) < oldest);
  for (const name of deleted) rmSync(join(dir, name));
  return { file, deleted };
}

/** Replaces the database with a backup. The services must be stopped. The replaced file is kept next to it. */
export function restoreDatabase(backup: string, target: string, now = new Date()): { replaced: string | null } {
  if (!existsSync(backup)) throw new Error(`${backup} does not exist`);
  assertHealthy(backup);
  mkdirSync(dirname(target), { recursive: true });
  let replaced: string | null = null;
  if (existsSync(target)) {
    // Opening and closing it once moves everything from the write-ahead log into the file.
    const db = new DatabaseSync(target);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    db.close();
    replaced = `${target}.replaced-${now.toISOString().replace(/[:.]/g, "-")}`;
    renameSync(target, replaced);
  }
  for (const suffix of ["-wal", "-shm"]) rmSync(`${target}${suffix}`, { force: true });
  copyFileSync(backup, target);
  return { replaced };
}
