import type { InjectOptions } from "fastify";
import { z } from "zod";
import { createOwnerKey } from "@website-to-agent/auth/owner-key.js";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { buildServer } from "./index.js";

const TOOL = "search_students";
const DEFINITION = {
  name: TOOL,
  version: 1,
  risk: "read_only",
  inputs: { student_id: { type: "string", required: true, maxLength: 40 } },
  preconditions: ["authenticated_session"],
  steps: [
    { navigate: "/students" },
    { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
    { click: { locator: { role: "button", name: "Search" } } },
    { assert: { locator: { role: "heading", name: "Student Results" } } },
    { extract: { fields: ["id", "name", "results"], columns: { id: "ID", name: "Name", results: "Results" } } },
  ],
  output: { type: "object", fields: ["id", "name", "results"] },
};

const created = z.object({ id: z.string() });
const key = z.object({ plaintext: z.string() });
const websites = z.object({ connections: z.array(z.object({ id: z.string(), baseUrl: z.string(), status: z.string() })) });
const workflows = z.object({ workflows: z.array(z.object({ id: z.string(), stableName: z.string(), liveVersion: z.number().nullable(), pendingVersion: z.number().nullable() })) });

export interface DemoKeys {
  owner: string;
  agent: string;
  visitor: string;
}

/**
 * Sets up a tenant with the demo school site and one approved tool. Everything goes through the
 * API's own routes, so the same checks and audit entries apply as for a person.
 * Returns the new keys, or null when the tool is already there.
 */
export async function seedDemo(dbPath: string, options: { tenantId: string; siteUrl: string }): Promise<DemoKeys | null> {
  const db = openDatabase(dbPath);
  let owner: string;
  try {
    runMigrations(db);
    const ready = db
      .prepare(
        `SELECT 1 FROM workflows w JOIN workflow_versions v ON v.workflow_id = w.id AND v.tenant_id = w.tenant_id
         WHERE w.tenant_id = ? AND w.stable_name = ? AND v.status = 'approved'`
      )
      .get(options.tenantId, TOOL);
    if (ready) return null;
    owner = createOwnerKey(db, { tenantId: options.tenantId, name: "demo-owner" }).plaintext;
  } finally {
    db.close();
  }

  const api = buildServer(dbPath, { draftProvider: null });
  async function call<T extends z.ZodTypeAny>(schema: T, method: "GET" | "POST", url: string, payload?: InjectOptions["payload"]): Promise<z.infer<T>> {
    const res = await api.inject({ method, url, headers: { "x-mcp-key": owner }, ...(payload && { payload }) });
    if (res.statusCode >= 400) throw new Error(`${method} ${url} answered ${res.statusCode}: ${String(res.json().error)}`);
    return schema.parse(res.json());
  }
  try {
    // An earlier attempt may have stopped halfway, so existing parts are reused.
    const origin = new URL(options.siteUrl).origin;
    const site =
      (await call(websites, "GET", "/connections")).connections.find((c) => c.baseUrl === origin && c.status === "active") ??
      (await call(created, "POST", "/connections", { baseUrl: origin }));
    const existing = (await call(workflows, "GET", "/workflows")).workflows.find((w) => w.stableName === TOOL);
    const { id } = existing ?? (await call(created, "POST", "/workflows", { stableName: TOOL, connectionId: site.id }));
    if (!existing?.pendingVersion) await call(z.unknown(), "POST", `/workflows/${id}/propose`, { definition: DEFINITION });
    await call(z.unknown(), "POST", `/workflows/${id}/approve`, {});
    const agent = await call(key, "POST", "/mcp-keys", { name: "demo-agent", role: "operator" });
    const visitor = await call(key, "POST", "/mcp-keys", { name: "demo-visitor", role: "viewer" });
    return { owner, agent: agent.plaintext, visitor: visitor.plaintext };
  } finally {
    await api.close();
  }
}
