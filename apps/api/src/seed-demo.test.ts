import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildFixtureServer } from "@website-to-agent/fixture-site";
import { buildServer } from "./index.js";
import { seedDemo } from "./seed-demo.js";
import { keyHeaders } from "./test-support.js";

let dir: string;
let dbPath: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-seed-"));
  dbPath = join(dir, "t.db");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it("sets up a tool that works, with one key per role, and changes nothing the second time", async () => {
  // As in a container: production rules, and the demo site is an internal address the operator listed.
  const site = buildFixtureServer();
  const siteUrl = await site.listen({ port: 0, host: "127.0.0.1" });
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("INTERNAL_SITE_ORIGINS", siteUrl);
  const options = { tenantId: "demo", siteUrl };
  const keys = await seedDemo(dbPath, options);
  if (!keys) throw new Error("expected keys");
  expect(await seedDemo(dbPath, options)).toBeNull();

  const api = buildServer(dbPath, { draftProvider: null });
  const call = (method: "GET" | "POST", url: string, key: string, payload?: object) => api.inject({ method, url, headers: { "x-mcp-key": key }, payload });
  const { workflows } = (await call("GET", "/workflows", keys.visitor)).json();
  expect(workflows).toMatchObject([{ stableName: "search_students", status: "approved", liveVersion: 1 }]);
  const run = { workflowId: workflows[0].id, inputs: { student_id: "STU-002" } };
  expect((await call("POST", "/executions", keys.visitor, run)).statusCode).toBe(403);
  expect((await call("POST", "/executions", keys.agent, run)).json()).toMatchObject({ ok: true, extracted: { rows: [{ name: "Diya Patel" }] } });
  expect((await call("POST", `/workflows/${workflows[0].id}/disable`, keys.agent)).statusCode).toBe(403);
  const { events } = (await call("GET", "/audit-events", keys.owner)).json() as { events: { action: string }[] };
  expect(events.map((e) => e.action).sort()).toEqual(["connection.create", "execution.run", "key.create", "key.create", "key.create", "workflow.approve", "workflow.propose"]);
  await api.close();
  await site.close();
}, 30_000);

it("continues after an attempt that stopped halfway, and explains a site that is not allowed", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const options = { tenantId: "demo", siteUrl: "http://demo-site:4100" };
  await expect(seedDemo(dbPath, options)).rejects.toThrow(/POST \/connections answered 400/);
  vi.stubEnv("INTERNAL_SITE_ORIGINS", "http://demo-site:4100");
  const api = buildServer(dbPath, { draftProvider: null });
  const headers = keyHeaders(dbPath, "demo");
  const { id: connectionId } = (await api.inject({ method: "POST", url: "/connections", headers, payload: { baseUrl: options.siteUrl } })).json();
  await api.inject({ method: "POST", url: "/workflows", headers, payload: { stableName: "search_students", connectionId } });
  expect(await seedDemo(dbPath, options)).not.toBeNull();
  expect((await api.inject({ method: "GET", url: "/connections", headers })).json().connections).toHaveLength(1);
  await api.close();
});
