import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupDatabase, openDatabase, restoreDatabase, runMigrations } from "./index.js";

let dir: string;
let backups: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-backup-"));
  backups = join(dir, "backups");
  path = join(dir, "app.db");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const tenants = (file: string) => {
  const db = openDatabase(file);
  const rows = db.prepare("SELECT id FROM tenants ORDER BY id").all().map((r) => r.id);
  db.close();
  return rows;
};
const add = (db: ReturnType<typeof openDatabase>, id: string) => db.prepare("INSERT INTO tenants (id, name) VALUES (?, ?)").run(id, id);

describe("backup and restore", () => {
  it("copies data that is still in the write-ahead log, and brings it back", () => {
    const db = openDatabase(path);
    runMigrations(db);
    add(db, "before");
    // The connection stays open, so nothing has been moved into app.db yet.
    const { file } = backupDatabase(db, backups, 14, new Date("2026-12-29T02:00:00Z"));
    expect(readdirSync(backups)).toEqual(["app-2026-12-29.db"]);
    add(db, "after");
    db.close();

    const { replaced } = restoreDatabase(file, path);
    expect(tenants(path)).toEqual(["before"]);
    expect(tenants(replaced as string)).toEqual(["after", "before"]);
  });

  it("replaces the copy of the same day and deletes only old copies", () => {
    const db = openDatabase(path);
    runMigrations(db);
    for (const day of ["01", "14", "15", "15", "29"]) backupDatabase(db, backups, 14, new Date(`2026-12-${day}T02:00:00Z`));
    writeFileSync(join(backups, "notes.txt"), "mine");
    const { deleted } = backupDatabase(db, backups, 14, new Date("2026-12-29T03:00:00Z"));
    expect(deleted).toEqual([]);
    expect(readdirSync(backups).sort()).toEqual(["app-2026-12-15.db", "app-2026-12-29.db", "notes.txt"]);
    expect(() => backupDatabase(db, backups, 0)).toThrow(/BACKUP_KEEP_DAYS/);
    db.close();
  });

  it("refuses a missing, damaged or foreign file and leaves the database alone", () => {
    const db = openDatabase(path);
    runMigrations(db);
    add(db, "mine");
    db.close();
    const broken = join(dir, "broken.db");
    writeFileSync(broken, "this is not a database, only text that is long enough to be read as one".repeat(20));
    const foreign = join(dir, "foreign.db");
    openDatabase(foreign).close();
    for (const file of [join(dir, "missing.db"), broken, foreign]) expect(() => restoreDatabase(file, path), file).toThrow();
    expect(tenants(path)).toEqual(["mine"]);
  });

  it("restores onto a new machine", () => {
    const db = openDatabase(path);
    runMigrations(db);
    add(db, "moved");
    const { file } = backupDatabase(db, backups, 14);
    db.close();
    const target = join(dir, "new", "app.db");
    expect(restoreDatabase(file, target).replaced).toBeNull();
    expect(tenants(target)).toEqual(["moved"]);
  });
});
