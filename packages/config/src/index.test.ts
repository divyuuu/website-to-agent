import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeOnSignal, demoSiteUrlFromEnv, loadConfig, loadDotEnv, mcpInternalUrlFromEnv, mcpPublicUrlFromEnv, repoRoot, resolveFromRepoRoot } from "./index.js";

const KEYS = ["APP_BASE_URL", "NODE_ENV", "FIXTURE_PORT", "DEMO_SITE_URL", "MCP_INTERNAL_URL", "API_PORT", "MCP_PORT", "MCP_PUBLIC_URL", "DATABASE_PATH", "W2A_TEST_FROM_FILE", "W2A_TEST_SHELL"] as const;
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

  it("follows API_PORT in the dashboard's address unless one is set", () => {
    process.env.API_PORT = "3100";
    delete process.env.APP_BASE_URL;
    expect(new URL(loadConfig().appBaseUrl).origin).toBe("http://localhost:3100");
    process.env.APP_BASE_URL = "https://demo.example.com";
    expect(new URL(loadConfig().appBaseUrl).origin).toBe("https://demo.example.com");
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

describe("addresses inside a container setup", () => {
  it("reaches the MCP server at the internal address when there is one", () => {
    process.env.MCP_PUBLIC_URL = "https://mcp.example.com/mcp";
    delete process.env.MCP_INTERNAL_URL;
    expect(mcpInternalUrlFromEnv()).toBe("https://mcp.example.com/mcp");
    process.env.MCP_INTERNAL_URL = "http://mcp:3001/mcp";
    expect(mcpInternalUrlFromEnv()).toBe("http://mcp:3001/mcp");
  });

  it("knows the demo site, which in production exists only when configured", () => {
    for (const k of KEYS) delete process.env[k];
    expect(demoSiteUrlFromEnv()).toBe("http://localhost:4100");
    process.env.NODE_ENV = "production";
    expect(demoSiteUrlFromEnv()).toBeNull();
    process.env.DEMO_SITE_URL = "http://demo-site:4100/";
    expect(demoSiteUrlFromEnv()).toBe("http://demo-site:4100");
    process.env.DEMO_SITE_URL = "demo-site";
    expect(() => demoSiteUrlFromEnv()).toThrow(/DEMO_SITE_URL/);
  });

  it("closes the server before the process ends", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as unknown as typeof process.exit);
    const handlers: (() => void)[] = [];
    const once = vi.spyOn(process, "once").mockImplementation(((_signal: string, handler: () => void) => void handlers.push(handler)) as unknown as typeof process.once);
    const close = vi.fn(async () => expect(exit).not.toHaveBeenCalled());
    closeOnSignal({ close });
    expect(once.mock.calls.map(([signal]) => signal)).toEqual(["SIGINT", "SIGTERM"]);
    handlers[1]();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(close).toHaveBeenCalledOnce();
    once.mockRestore();
    exit.mockRestore();
  });
});
