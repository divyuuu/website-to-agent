import Fastify from "fastify";
import { providerFromEnv, type DraftProvider } from "@website-to-agent/ai-drafting";
import { closeOnSignal, demoSiteUrlFromEnv, loadConfig, loadDotEnv, mcpInternalUrlFromEnv, mcpPublicUrlFromEnv } from "@website-to-agent/config";
import { checkConnectionConfig } from "@website-to-agent/connections";
import {
  openDatabase,
  runMigrations,
  databasePathFromEnv,
} from "@website-to-agent/database";
import { registerAuth } from "./http.js";
import { registerConnectionRoutes } from "./connections.js";
import { registerWorkflowRoutes } from "./workflows.js";
import { registerExecutionRoutes } from "./executions.js";
import { registerKeyRoutes } from "./keys.js";
import { registerMetricsRoutes } from "./metrics.js";
import { registerAuditRoutes } from "./audit.js";
import { draftsPerDayFromEnv, registerDraftRoutes } from "./drafts.js";
import { registerInspectionRoutes, type InspectionOptions } from "./inspections.js";
import { registerMeRoutes } from "./me.js";
import { DEFAULT_WEB_DIST, registerWebRoutes } from "./web.js";
import { logEvent } from "@website-to-agent/observability";
import { redactError } from "@website-to-agent/secrets";

export interface ServerOptions {
  /** Folder with the built dashboard; defaults to apps/web/dist. */
  webDist?: string;
  /** MCP server address shown to users; defaults to MCP_PUBLIC_URL or the local MCP port. */
  mcpUrl?: string;
  inspections?: InspectionOptions;
  /** AI provider for drafting; defaults to MODEL_* from the environment. Null switches drafting off. */
  draftProvider?: DraftProvider | null;
}

export function buildServer(dbPath?: string, options: ServerOptions = {}) {
  const server = Fastify({ logger: false });

  server.get("/health", async () => ({
    ok: true,
    service: "website-to-agent-api",
  }));

  const path = dbPath ?? databasePathFromEnv();
  const db = openDatabase(path);
  runMigrations(db);
  server.get("/ready", async () => {
    db.prepare("SELECT 1").get();
    return { ok: true };
  });
  registerAuth(server, db);
  registerConnectionRoutes(server, db);
  registerWorkflowRoutes(server, db);
  registerExecutionRoutes(server, db);
  registerKeyRoutes(server, db);
  registerMetricsRoutes(server, db);
  registerAuditRoutes(server, db);
  const draftProvider = options.draftProvider === undefined ? providerFromEnv() : options.draftProvider;
  registerDraftRoutes(server, db, draftProvider);
  registerMeRoutes(server, db, {
    mcpUrl: options.mcpUrl ?? mcpPublicUrlFromEnv(),
    mcpCheckUrl: options.mcpUrl ?? mcpInternalUrlFromEnv(),
    demoSite: demoSiteUrlFromEnv(),
    aiDrafting: draftProvider !== null,
  });
  const inspectionsIdle = registerInspectionRoutes(server, db, options.inspections);
  registerWebRoutes(server, options.webDist ?? DEFAULT_WEB_DIST);
  server.setErrorHandler((error, req, reply) => {
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      logEvent("api.error", { route: req.routeOptions.url, error: redactError(error) });
      return reply.code(status).send({ ok: false, error: "internal error" });
    }
    return reply.code(status).send({ ok: false, error: redactError(error).slice(0, 300) });
  });
  server.setNotFoundHandler((_req, reply) => reply.code(404).send({ ok: false, error: "not found" }));
  server.addHook("onClose", async () => {
    await inspectionsIdle();
    db.close();
  });

  return server;
}

const isApiMain =
  !!process.argv[1] &&
  (process.argv[1].endsWith("apps/api/src/index.ts") ||
    process.argv[1].endsWith("apps\\api\\src\\index.ts"));

if (isApiMain) {
  loadDotEnv();
  // Wrong settings stop the start here, with a clear message.
  checkConnectionConfig();
  providerFromEnv();
  draftsPerDayFromEnv();
  const config = loadConfig();
  const server = buildServer(config.databasePath);
  closeOnSignal(server);
  server.listen({ port: config.apiPort, host: "0.0.0.0" }).then(() => {
    console.log(`API listening on ${config.apiPort} (database ${config.databasePath})`);
  });
}
