import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { repoRoot } from "@website-to-agent/config";
import { openDatabase } from "./index.js";

// The API and the MCP server start together on one file.

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "w2a-shared-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("lets several processes start on a new database at the same time", async () => {
  const path = join(dir, "app.db");
  const start = () =>
    new Promise<string>((done) => {
      const child = spawn(process.execPath, ["--import", "tsx", join(repoRoot, "packages/database/scripts/migrate.ts")], { cwd: repoRoot, env: { ...process.env, DATABASE_PATH: path } });
      let errors = "";
      child.stderr.on("data", (chunk: Buffer) => (errors += chunk.toString()));
      child.on("exit", (code) => done(code === 0 ? "ok" : errors));
    });
  expect(await Promise.all([start(), start(), start(), start()])).toEqual(["ok", "ok", "ok", "ok"]);
  const db = openDatabase(path);
  const { files, distinct } = db.prepare("SELECT COUNT(*) AS files, COUNT(DISTINCT filename) AS \"distinct\" FROM schema_migrations").get() as { files: number; distinct: number };
  db.close();
  expect(files).toBeGreaterThan(5);
  expect(distinct).toBe(files);
}, 30_000);
