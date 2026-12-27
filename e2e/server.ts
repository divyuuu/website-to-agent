/**
 * E2E stack: fixture site + API (/admin) on a fresh temporary database.
 * Started by playwright.config.ts (webServer). Ports come from E2E_API_PORT and
 * E2E_FIXTURE_PORT so they never collide with a developer's running servers.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFixtureServer } from "@website-to-agent/fixture-site";
import { buildServer } from "@website-to-agent/api";

const apiPort = Number(process.env.E2E_API_PORT ?? "3310");
const fixturePort = Number(process.env.E2E_FIXTURE_PORT ?? "4310");
process.env.NODE_ENV = "development";

const dir = mkdtempSync(join(tmpdir(), "w2a-e2e-"));
const fixture = buildFixtureServer();
const api = buildServer(join(dir, "e2e.db"));

await fixture.listen({ port: fixturePort, host: "127.0.0.1" });
await api.listen({ port: apiPort, host: "127.0.0.1" });
console.log(`e2e stack ready: api :${apiPort}, fixture :${fixturePort}`);

async function shutdown(): Promise<void> {
  await api.close();
  await fixture.close();
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
