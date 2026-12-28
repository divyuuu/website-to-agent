/**
 * E2E stack: fixture site, API with the dashboard (/app) and MCP server on a fresh temporary database.
 * A second small site serves the saved quotes.toscrape.com pages, so no test opens the real one.
 * AI drafting answers from a script, so no test calls a real provider.
 * Started by playwright.config.ts (webServer). Ports come from E2E_API_PORT, E2E_FIXTURE_PORT,
 * E2E_QUOTES_PORT and E2E_MCP_PORT so they never collide with a developer's running servers.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFixtureServer } from "@website-to-agent/fixture-site";
import { buildServer, type ServerOptions } from "@website-to-agent/api";
import { buildMcpServer } from "@website-to-agent/mcp-server";

const apiPort = Number(process.env.E2E_API_PORT ?? "3310");
const fixturePort = Number(process.env.E2E_FIXTURE_PORT ?? "4310");
const mcpPort = Number(process.env.E2E_MCP_PORT ?? "3311");
const quotesPort = Number(process.env.E2E_QUOTES_PORT ?? "4311");
process.env.NODE_ENV = "development";
process.env.DEMO_SITE_URL = `http://127.0.0.1:${fixturePort}`;
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");

const dir = mkdtempSync(join(tmpdir(), "w2a-e2e-"));
const fixture = buildFixtureServer();
const saved = (name: string) => readFileSync(new URL(`../packages/test-fixtures/quotes/${name}.html`, import.meta.url), "utf8");
const quotes = createServer((req, res) => {
  const page = req.method === "POST" ? "tag-love" : { "/login": "login", "/tag/love/": "tag-love" }[req.url ?? ""];
  res.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(page ? saved(page) : "not found");
});
/** Its first answer tries to leave the website, as a tricked model would; the second, after the refusal, is usable. */
const readNames = { do: "read_table", columns: [{ field: "name", header: "Name" }, { field: "results", header: "Results" }] };
const draftProvider: NonNullable<ServerOptions["draftProvider"]> = {
  name: "scripted",
  model: "scripted",
  ask: async ({ user }) => ({
    output: user.includes("<previous_answer>")
      ? {
          problem: null,
          toolName: "get_student_results",
          steps: [
            { do: "open", path: "/students" },
            { do: "fill", field: "Student ID", input: "student_id" },
            { do: "click", role: "button", name: "Search" },
            { do: "check", role: "heading", name: "Student Results" },
            readNames,
          ],
        }
      : { problem: null, toolName: "get_student_results", steps: [{ do: "open", path: "http://evil.example/" }, readNames] },
    model: "scripted",
    inputTokens: 0,
    outputTokens: 0,
  }),
};
const api = buildServer(join(dir, "e2e.db"), { mcpUrl: `http://127.0.0.1:${mcpPort}/mcp`, draftProvider });
const mcp = buildMcpServer(join(dir, "e2e.db"));

await fixture.listen({ port: fixturePort, host: "127.0.0.1" });
await new Promise<void>((ready) => quotes.listen(quotesPort, "127.0.0.1", ready));
await mcp.listen({ port: mcpPort, host: "127.0.0.1" });
await api.listen({ port: apiPort, host: "127.0.0.1" });
console.log(`e2e stack ready: api :${apiPort}, fixture :${fixturePort}`);

async function shutdown(): Promise<void> {
  await api.close();
  await mcp.close();
  await fixture.close();
  quotes.close();
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
