import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import {
  workflowDefinitionSchema,
  assertTransition,
  liveVersion,
  pendingVersion,
  summarizeStatus,
  isVersionStatus,
  type VersionState,
} from "@website-to-agent/workflow-engine";
import { audit } from "./audit-log.js";
import { actor, authOf, emptyBody, idParams, parse, requireRole } from "./http.js";

const workflowBody = z
  .object({
    stableName: z.string().max(80).regex(/^[a-z][a-z0-9_]*$/, "lowercase letters, digits and _; must start with a letter"),
    connectionId: z.string().min(1).max(64),
  })
  .strict();
/** `aiDraftId` marks a version that started as an AI draft, so the reviewer sees it. */
const proposeBody = z.object({ definition: z.unknown(), aiDraftId: z.string().min(1).max(64).optional() }).strict();
const versionParams = z.object({ id: z.string().min(1).max(64), version: z.coerce.number().int().min(1) }).strict();
const decisionBody = z.object({ version: z.number().int().min(1).optional() }).strict().optional();

function versionStates(db: DatabaseSync, tenantId: string, workflowId: string): VersionState[] {
  const rows = db
    .prepare("SELECT version, status FROM workflow_versions WHERE workflow_id = ? AND tenant_id = ? ORDER BY version")
    .all(workflowId, tenantId) as { version: number; status: string }[];
  return rows.flatMap((r) => (isVersionStatus(r.status) ? [{ version: r.version, status: r.status }] : []));
}

/** Recompute the workflow summary status from its versions (a disabled workflow stays disabled). */
function refreshStatus(db: DatabaseSync, tenantId: string, workflowId: string): string {
  const row = db
    .prepare("SELECT status FROM workflows WHERE id = ? AND tenant_id = ?")
    .get(workflowId, tenantId) as { status: string } | undefined;
  if (!row) return "missing";
  if (row.status === "disabled") return "disabled";
  const status = summarizeStatus(versionStates(db, tenantId, workflowId));
  db.prepare("UPDATE workflows SET status = ? WHERE id = ? AND tenant_id = ?").run(status, workflowId, tenantId);
  return status;
}

function loadWorkflow(db: DatabaseSync, tenantId: string, id: string) {
  return db
    .prepare(
      "SELECT id, stable_name AS stableName, status, connection_id AS connectionId FROM workflows WHERE id = ? AND tenant_id = ?"
    )
    .get(id, tenantId) as { id: string; stableName: string; status: string; connectionId: string } | undefined;
}

export function registerWorkflowRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.post("/workflows", async (req, reply) => {
    if (!requireRole(req, reply, "operator")) return reply;
    const body = parse(workflowBody, req.body, reply, "body");
    if (!body) return reply;
    const tenantId = authOf(req).tenantId;
    const conn = db
      .prepare("SELECT id FROM website_connections WHERE id = ? AND tenant_id = ?")
      .get(body.connectionId, tenantId) as { id: string } | undefined;
    if (!conn) return reply.code(404).send({ ok: false, error: "connection not found" });
    const taken = db
      .prepare("SELECT id FROM workflows WHERE tenant_id = ? AND stable_name = ?")
      .get(tenantId, body.stableName) as { id: string } | undefined;
    if (taken) return reply.code(409).send({ ok: false, error: "stableName already exists", workflowId: taken.id });
    const id = randomUUID();
    db.prepare(
      "INSERT INTO workflows (id, tenant_id, connection_id, stable_name, status) VALUES (?, ?, ?, ?, 'draft')"
    ).run(id, tenantId, body.connectionId, body.stableName);
    return reply.code(201).send({ ok: true, id, status: "draft" });
  });

  app.post("/workflows/:id/propose", async (req, reply) => {
    if (!requireRole(req, reply, "operator")) return reply;
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    const body = parse(proposeBody, req.body, reply, "body");
    if (!body) return reply;
    const tenantId = authOf(req).tenantId;
    const row = loadWorkflow(db, tenantId, params.id);
    if (!row) return reply.code(404).send({ ok: false, error: "workflow not found" });
    if (row.status === "disabled") {
      return reply.code(409).send({ ok: false, error: "workflow is disabled; enable it first" });
    }
    const states = versionStates(db, tenantId, row.id);
    const pending = pendingVersion(states);
    if (pending !== null) {
      return reply
        .code(409)
        .send({ ok: false, error: `version ${pending} is already proposed; approve or reject it first` });
    }
    const parsed = workflowDefinitionSchema.safeParse(body.definition);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "invalid definition", issues: parsed.error.issues });
    }
    if (parsed.data.name !== row.stableName) {
      return reply.code(400).send({ ok: false, error: "definition.name must match stableName" });
    }
    if (body.aiDraftId) {
      const draft = db.prepare("SELECT 1 FROM ai_drafts WHERE id = ? AND tenant_id = ? AND status = 'succeeded'").get(body.aiDraftId, tenantId);
      if (!draft) return reply.code(400).send({ ok: false, error: "aiDraftId is not a draft of this tenant" });
    }
    const version = states.reduce((max, v) => Math.max(max, v.version), 0) + 1;
    if (parsed.data.version !== version) {
      return reply.code(400).send({ ok: false, error: `definition.version must be ${version}` });
    }
    const versionId = randomUUID();
    db.prepare(
      "INSERT INTO workflow_versions (id, workflow_id, tenant_id, version, definition, status, ai_draft_id) VALUES (?, ?, ?, ?, ?, 'proposed', ?)"
    ).run(versionId, row.id, tenantId, version, JSON.stringify(parsed.data), body.aiDraftId ?? null);
    const workflowStatus = refreshStatus(db, tenantId, row.id);
    audit(db, tenantId, actor(req), "workflow.propose", row.id);
    return reply.send({ ok: true, version, versionId, status: "proposed", workflowStatus });
  });

  for (const decision of ["approve", "reject"] as const) {
    const to = decision === "approve" ? "approved" : "rejected";
    app.post(`/workflows/:id/${decision}`, async (req, reply) => {
      if (!requireRole(req, reply, "owner")) return reply;
      const params = parse(idParams, req.params, reply, "params");
      if (!params) return reply;
      const body = parse(decisionBody, req.body, reply, "body");
      if (body === undefined && reply.sent) return reply;
      const tenantId = authOf(req).tenantId;
      const row = loadWorkflow(db, tenantId, params.id);
      if (!row) return reply.code(404).send({ ok: false, error: "workflow not found" });
      if (row.status === "disabled") {
        return reply.code(409).send({ ok: false, error: "workflow is disabled; enable it first" });
      }
      const pending = pendingVersion(versionStates(db, tenantId, row.id));
      if (pending === null) {
        return reply.code(409).send({ ok: false, error: `cannot ${decision}: no proposed version` });
      }
      if (body?.version !== undefined && body.version !== pending) {
        return reply.code(409).send({ ok: false, error: `version ${pending} is the one waiting for review` });
      }
      assertTransition("proposed", to);
      if (to === "approved") {
        db.prepare(
          "UPDATE workflow_versions SET status = 'approved', approved_by = ?, approved_at = datetime('now') WHERE workflow_id = ? AND tenant_id = ? AND version = ?"
        ).run(actor(req), row.id, tenantId, pending);
      } else {
        db.prepare(
          "UPDATE workflow_versions SET status = 'rejected' WHERE workflow_id = ? AND tenant_id = ? AND version = ?"
        ).run(row.id, tenantId, pending);
      }
      const workflowStatus = refreshStatus(db, tenantId, row.id);
      audit(db, tenantId, actor(req), `workflow.${decision}`, row.id);
      return reply.send({ ok: true, status: to, version: pending, workflowStatus });
    });
  }

  for (const action of ["disable", "enable"] as const) {
    app.post(`/workflows/:id/${action}`, async (req, reply) => {
      if (!requireRole(req, reply, "owner")) return reply;
      const params = parse(idParams, req.params, reply, "params");
      if (!params) return reply;
      if (parse(emptyBody, req.body, reply, "body") === undefined && reply.sent) return reply;
      const tenantId = authOf(req).tenantId;
      const row = loadWorkflow(db, tenantId, params.id);
      if (!row) return reply.code(404).send({ ok: false, error: "workflow not found" });
      const disabled = row.status === "disabled";
      if (disabled === (action === "disable")) return reply.send({ ok: true, status: row.status });
      db.prepare("UPDATE workflows SET status = ? WHERE id = ? AND tenant_id = ?").run(disabled ? "draft" : "disabled", row.id, tenantId);
      const status = disabled ? refreshStatus(db, tenantId, row.id) : "disabled";
      audit(db, tenantId, actor(req), `workflow.${action}`, row.id);
      return reply.send({ ok: true, status });
    });
  }

  app.get("/workflows", async (req) => {
    const tenantId = authOf(req).tenantId;
    const rows = db
      .prepare(
        `SELECT w.id, w.stable_name AS stableName, w.status, w.connection_id AS connectionId,
           (SELECT MAX(v.version) FROM workflow_versions v WHERE v.workflow_id = w.id AND v.tenant_id = w.tenant_id AND v.status = 'approved') AS liveVersion,
           (SELECT MAX(v.version) FROM workflow_versions v WHERE v.workflow_id = w.id AND v.tenant_id = w.tenant_id AND v.status = 'proposed') AS pendingVersion
         FROM workflows w WHERE w.tenant_id = ? ORDER BY w.stable_name`
      )
      .all(tenantId);
    return { ok: true, workflows: rows };
  });

  app.get("/workflows/:id/versions/:version", async (req, reply) => {
    const params = parse(versionParams, req.params, reply, "params");
    if (!params) return reply;
    const row = db
      .prepare(
        `SELECT version, status, approved_by AS approvedBy, approved_at AS approvedAt, created_at AS createdAt, definition, ai_draft_id IS NOT NULL AS aiAssisted
         FROM workflow_versions WHERE workflow_id = ? AND version = ? AND tenant_id = ?`
      )
      .get(params.id, params.version, authOf(req).tenantId) as { definition: string; aiAssisted: number } | undefined;
    if (!row) return reply.code(404).send({ ok: false, error: "version not found" });
    return { ok: true, version: { ...row, aiAssisted: row.aiAssisted === 1, definition: JSON.parse(row.definition) as unknown } };
  });

  app.get("/workflows/:id", async (req, reply) => {
    const params = parse(idParams, req.params, reply, "params");
    if (!params) return reply;
    const tenantId = authOf(req).tenantId;
    const row = db
      .prepare(
        `SELECT w.id, w.stable_name AS stableName, w.status, w.connection_id AS connectionId,
                c.base_url AS baseUrl, c.status AS connectionStatus
         FROM workflows w JOIN website_connections c ON c.id = w.connection_id AND c.tenant_id = w.tenant_id
         WHERE w.id = ? AND w.tenant_id = ?`
      )
      .get(params.id, tenantId) as Record<string, unknown> | undefined;
    if (!row) return reply.code(404).send({ ok: false, error: "workflow not found" });
    const versions = (
      db
        .prepare(
          `SELECT version, status, approved_by AS approvedBy, approved_at AS approvedAt, created_at AS createdAt, definition,
             ai_draft_id IS NOT NULL AS aiAssisted FROM workflow_versions WHERE workflow_id = ? AND tenant_id = ? ORDER BY version`
        )
        .all(params.id, tenantId) as { version: number; status: string; definition: string; aiAssisted: number }[]
    ).map((v) => ({ ...v, aiAssisted: v.aiAssisted === 1, definition: JSON.parse(v.definition) as unknown }));
    const states = versions.flatMap((v) => (isVersionStatus(v.status) ? [{ version: v.version, status: v.status }] : []));
    return {
      ok: true,
      workflow: { ...row, liveVersion: liveVersion(states), pendingVersion: pendingVersion(states) },
      versions,
    };
  });
}
