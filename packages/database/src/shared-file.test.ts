import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { repoRoot } from "@website-to-agent/config";

// The API, the MCP server and the scripts open one file, often at the same moment.

/** Opens and migrates the database it is told to, at the given time, and answers "ok" or the error. */
const CHILD = `
const { openDatabase, runMigrations } = await import(${JSON.stringify(pathToFileURL(join(repoRoot, "packages/database/src/index.ts")).href)});
process.on("message", ({ path, at }) => {
  while (Date.now() < at);
  try {
    const db = openDatabase(path);
    runMigrations(db);
    db.close();
    process.send("ok");
  } catch (err) {
    process.send(err.message);
  }
});
process.send("ready");
`;

let dir: string;
let children: ChildProcess[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-shared-"));
  children = Array.from({ length: 5 }, () =>
    spawn(process.execPath, ["--no-warnings", "--import", "tsx", "--input-type=module", "--eval", CHILD], { cwd: repoRoot, stdio: ["ignore", "ignore", "inherit", "ipc"] })
  );
});
afterEach(async () => {
  await Promise.all(children.map((child) => new Promise((done) => child.once("exit", done).kill())));
  rmSync(dir, { recursive: true, force: true });
});

const answers = () => Promise.all(children.map((child) => new Promise<string>((done) => child.once("message", (text) => done(String(text))))));

it("lets several processes start on a new database at the same time", async () => {
  await answers();
  // One round can pass by luck; without the retry and the lock, some of these always failed.
  for (let round = 0; round < 40; round++) {
    const results = answers();
    for (const child of children) child.send({ path: join(dir, `${round}.db`), at: Date.now() + 20 });
    expect(await results, `round ${round}`).toEqual(children.map(() => "ok"));
  }
}, 60_000);
