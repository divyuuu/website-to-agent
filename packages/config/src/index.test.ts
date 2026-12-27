import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, loadDotEnv, mcpPublicUrlFromEnv, repoRoot, resolveFromRepoRoot } from "./index.js";

const KEYS = ["API_PORT", "MCP_PORT", "MCP_PUBLIC_URL", "DATABASE_PATH", "W2A_TEST_FROM_FILE", "W2A_TEST_SHELL"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("config", () => {
  it("uses defaults and resolves the database path against the repo root", () => {
    for (const k of KEYS) delete process.env[k];
    const config = loadConfig();
    expect(config.apiPort).toBe(3000);
    expect(config.mcpPort).toBe(3001);
    expect(config.databasePath).toBe(join(repoRoot, "data", "app.db"));
    expect(resolveFromRepoRoot("/abs/x.db")).toBe("/abs/x.db");
  });

  it("rejects invalid ports", () => {
    process.env.API_PORT = "not-a-port";
    expect(() => loadConfig()).toThrow(/API_PORT must be a port number/);
    process.env.API_PORT = "70000";
    expect(() => loadConfig()).toThrow(/API_PORT/);
  });

  it("loads a .env file without overriding variables already set", () => {
    const dir = mkdtempSync(join(tmpdir(), "w2a-env-"));
    try {
      const file = join(dir, ".env");
      writeFileSync(file, "W2A_TEST_FROM_FILE=file\nW2A_TEST_SHELL=file\n");
      process.env.W2A_TEST_SHELL = "shell";
      expect(loadDotEnv(file)).toBe(true);
      expect(process.env.W2A_TEST_FROM_FILE).toBe("file");
      expect(process.env.W2A_TEST_SHELL).toBe("shell");
      expect(loadDotEnv(join(dir, "missing.env"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("MCP address for agents", () => {
  it("defaults to the local MCP port and accepts only http(s) URLs", () => {
    delete process.env.MCP_PUBLIC_URL;
    process.env.MCP_PORT = "3101";
    expect(mcpPublicUrlFromEnv()).toBe("http://localhost:3101/mcp");
    process.env.MCP_PUBLIC_URL = "https://mcp.example.com/mcp";
    expect(mcpPublicUrlFromEnv()).toBe("https://mcp.example.com/mcp");
    for (const bad of ["not a url", "javascript:alert(1)"]) {
      process.env.MCP_PUBLIC_URL = bad;
      expect(() => mcpPublicUrlFromEnv(), bad).toThrow(/MCP_PUBLIC_URL/);
    }
  });
});
