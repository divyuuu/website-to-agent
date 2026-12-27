import { randomBytes, randomUUID, createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type KeyRole = "owner" | "operator" | "viewer";

export interface AuthContext {
  tenantId: string;
  role: KeyRole;
  keyId: string | null;
  viaHeader: boolean;
}

const RANK: Record<KeyRole, number> = { viewer: 1, operator: 2, owner: 3 };
const ROLES: KeyRole[] = ["owner", "operator", "viewer"];

export function isKeyRole(raw: unknown): raw is KeyRole {
  return typeof raw === "string" && (ROLES as string[]).includes(raw);
}

export function canPerform(role: KeyRole, required: KeyRole): boolean {
  return (RANK[role] ?? 0) >= (RANK[required] ?? 0);
}

export function hashKey(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

export function newKeyPlaintext(): string {
  return `w2a_${randomBytes(16).toString("hex")}`;
}

/**
 * The `x-tenant-id` header bootstrap is a local-development convenience only.
 * ALLOW_HEADER_AUTH=true|false forces it on or off; otherwise it is on only when
 * NODE_ENV is exactly "development". Even when on, it cannot act for a tenant
 * that already has an active owner key (see resolveAuth).
 */
export function headerAuthAllowed(): boolean {
  const flag = process.env.ALLOW_HEADER_AUTH?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  return process.env.NODE_ENV === "development";
}

const TENANT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isValidTenantId(raw: unknown): raw is string {
  return typeof raw === "string" && TENANT_ID.test(raw);
}

/** Stable audit actor for an authenticated request. */
export function actorOf(auth: Pick<AuthContext, "keyId" | "tenantId">): string {
  return auth.keyId ? `key:${auth.keyId}` : `header:${auth.tenantId}`;
}

export function tenantHasOwnerKey(db: DatabaseSync, tenantId: string): boolean {
  const row = db
    .prepare("SELECT 1 AS hit FROM mcp_keys WHERE tenant_id = ? AND role = 'owner' AND revoked = 0 LIMIT 1")
    .get(tenantId) as { hit: number } | undefined;
  return !!row;
}

function ensureTenant(db: DatabaseSync, tenantId: string): void {
  db.prepare("INSERT OR IGNORE INTO tenants (id, name) VALUES (?, ?)").run(tenantId, tenantId);
}

export function createMcpKey(
  db: DatabaseSync,
  tenantId: string,
  name: string,
  role: KeyRole,
  actor = "system"
): { id: string; plaintext: string } {
  ensureTenant(db, tenantId);
  const id = randomUUID();
  const plaintext = newKeyPlaintext();
  db.prepare(
    "INSERT INTO mcp_keys (id, tenant_id, key_hash, name, role, revoked) VALUES (?, ?, ?, ?, ?, 0)"
  ).run(id, tenantId, hashKey(plaintext), name, role);
  db.prepare(
    "INSERT INTO audit_events (id, tenant_id, actor, action, target) VALUES (?, ?, ?, ?, ?)"
  ).run(randomUUID(), tenantId, actor, "key.create", id);
  return { id, plaintext };
}

export function revokeMcpKey(db: DatabaseSync, tenantId: string, keyId: string, actor = "system"): boolean {
  const row = db
    .prepare("SELECT id FROM mcp_keys WHERE id = ? AND tenant_id = ? AND revoked = 0")
    .get(keyId, tenantId) as { id: string } | undefined;
  if (!row) return false;
  db.prepare("UPDATE mcp_keys SET revoked = 1 WHERE id = ? AND tenant_id = ?").run(keyId, tenantId);
  db.prepare(
    "INSERT INTO audit_events (id, tenant_id, actor, action, target) VALUES (?, ?, ?, ?, ?)"
  ).run(randomUUID(), tenantId, actor, "key.revoke", keyId);
  return true;
}

export function resolveKey(
  db: DatabaseSync,
  plaintext: string
): { tenantId: string; role: KeyRole; keyId: string } | null {
  if (!plaintext.startsWith("w2a_")) return null;
  const row = db
    .prepare("SELECT id, tenant_id AS tenantId, role, revoked FROM mcp_keys WHERE key_hash = ?")
    .get(hashKey(plaintext)) as
    | { id: string; tenantId: string; role: string; revoked: number }
    | undefined;
  if (!row || row.revoked) return null;
  if (!isKeyRole(row.role)) return null;
  return { tenantId: row.tenantId, role: row.role, keyId: row.id };
}

export function resolveAuth(
  db: DatabaseSync,
  headers: Record<string, unknown>
): AuthContext | null {
  const rawKey = headers["x-mcp-key"];
  if (typeof rawKey === "string" && rawKey) {
    const hit = resolveKey(db, rawKey.trim());
    if (!hit) return null;
    return { tenantId: hit.tenantId, role: hit.role, keyId: hit.keyId, viaHeader: false };
  }
  const rawTenant = headers["x-tenant-id"];
  if (typeof rawTenant !== "string" || !headerAuthAllowed()) return null;
  const tenantId = rawTenant.trim();
  if (!isValidTenantId(tenantId)) return null;
  // Bootstrap only: once a tenant has an owner key, it must be used.
  if (tenantHasOwnerKey(db, tenantId)) return null;
  ensureTenant(db, tenantId);
  return { tenantId, role: "owner", keyId: null, viaHeader: true };
}
