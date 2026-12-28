import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface AppConfig {
  nodeEnv: string;
  apiPort: number;
  mcpPort: number;
  /** Address agents use to reach the MCP server, shown on the dashboard's connect page. */
  mcpPublicUrl: string;
  databasePath: string;
  appBaseUrl: string;
  logLevel: string;
}

/** Absolute path of the repository root (this file lives in packages/config/src). */
export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** Resolve a path against the repo root unless it is already absolute. */
export function resolveFromRepoRoot(path: string): string {
  return isAbsolute(path) ? path : resolve(repoRoot, path);
}

/**
 * Load `<repo>/.env` into process.env with Node's built-in loader.
 * Variables already set in the environment win over the file.
 */
export function loadDotEnv(file = join(repoRoot, ".env")): boolean {
  if (!existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

function port(name: string, fallback: string): number {
  const raw = required(name, fallback);
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new Error(`${name} must be a port number (0-65535)`);
  }
  return value;
}

export const DEFAULT_DATABASE_PATH = "./data/app.db";

function httpUrl(name: string, raw: string): string {
  if (!URL.canParse(raw)) throw new Error(`${name} must be a URL`);
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${name} must be http or https`);
  return url.toString();
}

/** MCP_PUBLIC_URL, or the local MCP server on MCP_PORT. */
export function mcpPublicUrlFromEnv(): string {
  return httpUrl("MCP_PUBLIC_URL", process.env.MCP_PUBLIC_URL?.trim() || `http://localhost:${port("MCP_PORT", "3001")}/mcp`);
}

/** Where the API itself reaches the MCP server, if that is not the public address (containers). */
export function mcpInternalUrlFromEnv(): string {
  return httpUrl("MCP_INTERNAL_URL", process.env.MCP_INTERNAL_URL?.trim() || mcpPublicUrlFromEnv());
}

/** The bundled demo school site, or null when it is not part of this installation. */
export function demoSiteUrlFromEnv(): string | null {
  const raw = process.env.DEMO_SITE_URL?.trim() || (process.env.NODE_ENV === "production" ? "" : `http://localhost:${port("FIXTURE_PORT", "4100")}`);
  return raw ? new URL(httpUrl("DEMO_SITE_URL", raw)).origin : null;
}

/** Finishes running requests before the process ends, for example when a container is replaced. */
export function closeOnSignal(app: { close: () => PromiseLike<unknown> }): void {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      app.close().then(
        () => process.exit(0),
        () => process.exit(1)
      );
    });
  }
}

export function loadConfig(): AppConfig {
  return {
    nodeEnv: required("NODE_ENV", "development"),
    apiPort: port("API_PORT", "3000"),
    mcpPort: port("MCP_PORT", "3001"),
    mcpPublicUrl: mcpPublicUrlFromEnv(),
    databasePath: resolveFromRepoRoot(process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH),
    appBaseUrl: httpUrl("APP_BASE_URL", process.env.APP_BASE_URL?.trim() || `http://localhost:${port("API_PORT", "3000")}`),
    logLevel: required("LOG_LEVEL", "info"),
  };
}
