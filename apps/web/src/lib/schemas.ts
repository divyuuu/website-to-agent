import { z } from "zod";
import { siteInspectionSchema } from "@website-to-agent/inspection/schema.js";
import { workflowDefinitionSchema } from "@website-to-agent/workflow-engine/schema.js";

/** Shapes of the API answers the dashboard reads. Every response is parsed before use. */

export const roleSchema = z.enum(["owner", "operator", "viewer"]);
export type Role = z.infer<typeof roleSchema>;

export const meSchema = z.object({
  tenantId: z.string(),
  role: roleSchema,
  keyId: z.string().nullable(),
  keyName: z.string().nullable(),
  mcpUrl: z.string(),
  /** Address of the bundled demo school site, if this installation has it. */
  demoSite: z.string().nullable(),
  /** False when the server has no AI provider; the dashboard then hides AI drafting. */
  aiDrafting: z.boolean(),
});
export type Me = z.infer<typeof meSchema>;

export const connectionSchema = z.object({
  id: z.string(),
  baseUrl: z.string(),
  status: z.string(),
  createdAt: z.string(),
  workflowCount: z.number(),
  /** What kind of address it is; "not_allowed" means the server's settings changed since it was connected. */
  kind: z.enum(["local", "internal", "public", "not_allowed"]),
  approvedAt: z.string().nullable(),
  signInSavedAt: z.string().nullable(),
  signInPath: z.string().nullable(),
});
export type Connection = z.infer<typeof connectionSchema>;
export const connectionsSchema = z.object({ connections: z.array(connectionSchema) });

export const workflowRowSchema = z.object({
  id: z.string(),
  stableName: z.string(),
  status: z.string(),
  connectionId: z.string(),
  liveVersion: z.number().nullable(),
  pendingVersion: z.number().nullable(),
});
export type WorkflowRow = z.infer<typeof workflowRowSchema>;
export const workflowsSchema = z.object({ workflows: z.array(workflowRowSchema) });

export const versionSchema = z.object({
  version: z.number(),
  status: z.string(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  createdAt: z.string(),
  aiAssisted: z.boolean(),
  definition: z.unknown(),
});
export type Version = z.infer<typeof versionSchema>;
export const workflowDetailSchema = z.object({
  workflow: workflowRowSchema.extend({ baseUrl: z.string(), connectionStatus: z.string() }),
  versions: z.array(versionSchema),
});
export type WorkflowDetail = z.infer<typeof workflowDetailSchema>;

export const executionRowSchema = z.object({
  id: z.string(),
  status: z.string(),
  durationMs: z.number().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  version: z.number().nullable(),
  workflowId: z.string().nullable(),
  workflowName: z.string().nullable(),
});
export type ExecutionRow = z.infer<typeof executionRowSchema>;
export const executionsPageSchema = z.object({ executions: z.array(executionRowSchema), nextBefore: z.number().nullable() });

const rowSchema = z.union([z.record(z.string()), z.array(z.string())]);
export const runResultSchema = z.object({
  fields: z.array(z.string()).default([]),
  rows: z.array(rowSchema).default([]),
  truncated: z.boolean().optional(),
});
export type RunResult = z.infer<typeof runResultSchema>;
export const executionDetailSchema = z.object({ execution: executionRowSchema.extend({ result: runResultSchema.nullable() }) });

export const runResponseSchema = z.object({
  ok: z.boolean(),
  executionId: z.string(),
  status: z.string(),
  version: z.number(),
  durationMs: z.number().optional(),
  error: z.string().optional(),
  extracted: runResultSchema.optional(),
});
export type RunResponse = z.infer<typeof runResponseSchema>;

export const keyRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: roleSchema,
  revoked: z.number(),
  createdAt: z.string(),
});
export type KeyRow = z.infer<typeof keyRowSchema>;
export const keysSchema = z.object({ keys: z.array(keyRowSchema) });
export const createdKeySchema = z.object({ id: z.string(), plaintext: z.string(), role: roleSchema });

export const auditEventSchema = z.object({
  id: z.string(),
  actor: z.string(),
  action: z.string(),
  target: z.string(),
  createdAt: z.string(),
  actorName: z.string().nullable(),
  targetName: z.string().nullable(),
});
export type AuditEvent = z.infer<typeof auditEventSchema>;
export const auditPageSchema = z.object({ events: z.array(auditEventSchema), nextBefore: z.number().nullable() });

export const mcpCheckSchema = z.object({
  connected: z.boolean(),
  error: z.string().nullable(),
  tools: z.array(z.string()),
  latencyMs: z.number(),
});

export const createdSchema = z.object({ id: z.string() });
export const proposedSchema = z.object({ version: z.number() });
export const aiDraftSchema = z.object({ id: z.string(), definition: workflowDefinitionSchema });
export const okSchema = z.object({ ok: z.literal(true) });
export const inspectionSchema = z.object({
  inspection: z.object({
    id: z.string(),
    path: z.string(),
    signedIn: z.boolean(),
    status: z.enum(["running", "succeeded", "failed"]),
    error: z.string().nullable(),
    result: siteInspectionSchema.nullable(),
  }),
});
export type { SiteInspection } from "@website-to-agent/inspection/schema.js";
