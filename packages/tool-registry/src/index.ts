import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

export interface ToolDef {
  name: string;
  description: string;
  version: number;
  risk: string;
  timeoutMs: number;
}

export interface ResolvedTool {
  workflowId: string;
  workflowVersionId: string;
  version: number;
  definition: Record<string, unknown>;
  baseUrl: string;
  risk: string;
}

/**
 * Everything needed to decide whether a workflow may run, whatever its state.
 * `version*` fields describe the live (highest approved) version, or are null.
 */
export interface ExecutionTarget {
  workflowId: string;
  stableName: string;
  workflowStatus: string;
  connectionId: string;
  connectionStatus: string;
  baseUrl: string;
  versionId: string | null;
  version: number | null;
  definition: Record<string, unknown> | null;
}

const LIVE_VERSION = `(SELECT MAX(x.version) FROM workflow_versions x
   WHERE x.workflow_id = w.id AND x.tenant_id = w.tenant_id AND x.status = 'approved')`;

const TARGET_SELECT = `SELECT w.id AS workflowId, w.stable_name AS stableName, w.status AS workflowStatus,
       c.id AS connectionId, c.status AS connectionStatus, c.base_url AS baseUrl,
       v.id AS versionId, v.version AS version, v.definition AS definition
FROM workflows w
JOIN website_connections c ON c.id = w.connection_id AND c.tenant_id = w.tenant_id
LEFT JOIN workflow_versions v ON v.workflow_id = w.id AND v.tenant_id = w.tenant_id
  AND v.status = 'approved' AND v.version = ${LIVE_VERSION}`;

type TargetRow = Omit<ExecutionTarget, "definition"> & { definition: string | null };

function toTarget(row: TargetRow | undefined): ExecutionTarget | null {
  if (!row) return null;
  return { ...row, definition: row.definition ? (JSON.parse(row.definition) as Record<string, unknown>) : null };
}

/** Look up a tenant's workflow by id or by tool (stable) name, with its live version. */
export function findExecutionTarget(
  db: DatabaseSync,
  tenantId: string,
  by: { workflowId: string } | { toolName: string }
): ExecutionTarget | null {
  if ("workflowId" in by) {
    return toTarget(
      db.prepare(`${TARGET_SELECT} WHERE w.tenant_id = ? AND w.id = ?`).get(tenantId, by.workflowId) as TargetRow | undefined
    );
  }
  return toTarget(
    db.prepare(`${TARGET_SELECT} WHERE w.tenant_id = ? AND w.stable_name = ?`).get(tenantId, by.toolName) as
      | TargetRow
      | undefined
  );
}

/** A target can serve tools only with a live version, an enabled workflow and an active connection. */
export function isServable(t: ExecutionTarget): boolean {
  return t.versionId !== null && t.workflowStatus !== "disabled" && t.connectionStatus === "active";
}

export function listApprovedTools(db: DatabaseSync, tenantId: string): ToolDef[] {
  const rows = db
    .prepare(
      `${TARGET_SELECT}
       WHERE w.tenant_id = ? AND w.status <> 'disabled' AND c.status = 'active' AND v.id IS NOT NULL
       ORDER BY w.stable_name`
    )
    .all(tenantId) as TargetRow[];
  return rows.map((r) => {
    const def = JSON.parse(r.definition ?? "{}") as { risk?: string };
    return {
      name: r.stableName,
      description: `Run approved workflow ${r.stableName} (v${r.version}). Read-only website task.`,
      version: r.version ?? 0,
      risk: def.risk ?? "read_only",
      timeoutMs: 30000,
    };
  });
}

export function resolveTool(db: DatabaseSync, tenantId: string, toolName: string): ResolvedTool | null {
  const t = findExecutionTarget(db, tenantId, { toolName });
  if (!t || !isServable(t) || !t.definition || !t.versionId || t.version === null) return null;
  return {
    workflowId: t.workflowId,
    workflowVersionId: t.versionId,
    version: t.version,
    definition: t.definition,
    baseUrl: t.baseUrl,
    risk: (t.definition.risk as string) ?? "read_only",
  };
}

export function buildInputShape(definition: {
  inputs?: Record<string, { maxLength?: number; required?: boolean }>;
}): Record<string, z.ZodTypeAny> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [name, def] of Object.entries(definition.inputs ?? {})) {
    const max = Math.min(Math.max(def.maxLength ?? 200, 1), 200);
    const field = z.string().max(max);
    shape[name] = def.required ? field : field.optional();
  }
  return shape;
}
