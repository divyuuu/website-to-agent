import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { repoRoot } from "@website-to-agent/config";

export const DEFAULT_WEB_DIST = join(repoRoot, "apps", "web", "dist");

const SECURITY_HEADERS = {
  // Inline style attributes are needed by the dialog library; scripts only ever come from our own files.
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

const NOT_BUILT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Dashboard not built</title></head>
<body><h1>The dashboard is not built yet</h1><p>Run <code>pnpm build</code> in the project folder, then restart the API.</p></body></html>`;

/** Serves the built dashboard (apps/web/dist) at /app, with client-side routes falling back to index.html. */
export function registerWebRoutes(app: FastifyInstance, distDir: string): void {
  // "/admin" was the setup page before the dashboard; old links keep working.
  for (const path of ["/", "/admin", "/app"]) app.get(path, async (_req, reply) => reply.redirect("/app/"));

  if (!existsSync(join(distDir, "index.html"))) {
    app.get("/app/*", async (_req, reply) => reply.code(503).type("text/html").send(NOT_BUILT));
    return;
  }

  void app.register(fastifyStatic, { root: distDir, serve: false });
  app.get<{ Params: { "*": string } }>("/app/*", async (req, reply) => {
    reply.headers(SECURITY_HEADERS);
    const file = req.params["*"];
    // Built assets have content hashes in their names, so they can be cached forever.
    if (file.startsWith("assets/")) return reply.sendFile(file, { immutable: true, maxAge: "365d" });
    if (file === "favicon.svg") return reply.sendFile(file);
    return reply.header("cache-control", "no-cache").sendFile("index.html", { cacheControl: false });
  });
}
