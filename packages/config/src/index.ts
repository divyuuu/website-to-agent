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

/** MCP_PUBLIC_URL, or the local MCP server on MCP_PORT. */
export function mcpPublicUrlFromEnv(): string {
  const raw = process.env.MCP_PUBLIC_URL?.trim() || `http://localhost:${port("MCP_PORT", "3001")}/mcp`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("MCP_PUBLIC_URL must be a URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("MCP_PUBLIC_URL must be http or https");
  return url.toString();
}

export function loadConfig(): AppConfig {
  return {
    nodeEnv: required("NODE_ENV", "development"),
    apiPort: port("API_PORT", "3000"),
    mcpPort: port("MCP_PORT", "3001"),
    mcpPublicUrl: mcpPublicUrlFromEnv(),
    databasePath: resolveFromRepoRoot(process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH),
    appBaseUrl: required("APP_BASE_URL", "http://localhost:3000"),
    logLevel: required("LOG_LEVEL", "info"),
  };
}
