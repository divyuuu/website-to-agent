/**
 * pnpm dev:all — start the fixture site, the API (+ dashboard at /app) and the MCP server together.
 *
 * - Loads <repo>/.env (shell variables win), so every process sees the same settings.
 * - Resolves DATABASE_PATH once to an absolute path, so all three share one SQLite file.
 * - Defaults NODE_ENV to development (this is a local dev command).
 * - Ctrl+C stops all three; if one exits, the others are stopped too.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const rawDb = process.env.DATABASE_PATH?.trim() || "./data/app.db";
const env: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: process.env.NODE_ENV || "development",
  DATABASE_PATH: isAbsolute(rawDb) ? rawDb : resolve(root, rawDb),
};

const services = [
  { name: "fixture", entry: "packages/test-fixtures/site/src/server.ts" },
  { name: "api", entry: "apps/api/src/index.ts" },
  { name: "mcp", entry: "apps/mcp-server/src/index.ts" },
];

const children: ChildProcess[] = [];
let stopping = false;

function prefix(name: string, chunk: Buffer, out: NodeJS.WriteStream): void {
  for (const line of chunk.toString().split(/\r?\n/)) {
    if (line) out.write(`[${name}] ${line}\n`);
  }
}

function stopAll(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill();
  }
  setTimeout(() => process.exit(code), 500).unref();
}

console.log(`[dev:all] NODE_ENV=${env.NODE_ENV} DATABASE_PATH=${env.DATABASE_PATH}`);
console.log(
  `[dev:all] dashboard http://localhost:${env.API_PORT ?? 3000}/app  mcp http://localhost:${env.MCP_PORT ?? 3001}/mcp  demo site http://localhost:${env.FIXTURE_PORT ?? 4100}`
);

for (const service of services) {
  const child = spawn(process.execPath, ["--import", "tsx", join(root, service.entry)], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (c: Buffer) => prefix(service.name, c, process.stdout));
  child.stderr?.on("data", (c: Buffer) => prefix(service.name, c, process.stderr));
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(`[dev:all] ${service.name} exited with code ${code}; stopping the others.`);
      stopAll(code ?? 1);
    }
  });
  children.push(child);
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
