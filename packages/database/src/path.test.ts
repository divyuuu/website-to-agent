import { afterEach, describe, expect, it } from "vitest";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { databasePathFromEnv } from "./index.js";

// B3: API, MCP server and the migrate script must all open the same database file.

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..");
const saved = { path: process.env.DATABASE_PATH, cwd: process.cwd() };

afterEach(() => {
  if (saved.path === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = saved.path;
  process.chdir(saved.cwd);
});

describe("database path (B3)", () => {
  it("resolves the default path against the repo root", () => {
    delete process.env.DATABASE_PATH;
    expect(databasePathFromEnv()).toBe(join(repoRoot, "data", "app.db"));
  });

  it("resolves a relative DATABASE_PATH against the repo root, whatever the cwd", () => {
    process.env.DATABASE_PATH = "./data/custom.db";
    process.chdir(join(repoRoot, "apps", "api"));
    const fromApi = databasePathFromEnv();
    process.chdir(join(repoRoot, "apps", "mcp-server"));
    const fromMcp = databasePathFromEnv();
    expect(isAbsolute(fromApi)).toBe(true);
    expect(fromApi).toBe(join(repoRoot, "data", "custom.db"));
    expect(fromMcp).toBe(fromApi);
  });

  it("keeps an absolute DATABASE_PATH as is", () => {
    const abs = join(repoRoot, "tmp-abs", "x.db");
    process.env.DATABASE_PATH = abs;
    expect(databasePathFromEnv()).toBe(abs);
  });
});
