-- Public websites (Phase 9): an owner approves each one, and sign-in details are stored encrypted.

ALTER TABLE website_connections ADD COLUMN approved_by TEXT;
ALTER TABLE website_connections ADD COLUMN approved_at TEXT;

-- Before 006 only websites on the same computer could be connected, and they needed no approval.
UPDATE website_connections SET approved_by = 'migration-006', approved_at = created_at;

CREATE TABLE IF NOT EXISTS connection_sign_ins (
  connection_id TEXT PRIMARY KEY REFERENCES website_connections(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  -- AES-256-GCM (packages/secrets/src/encryption.ts); never readable through the API.
  secret TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sign_ins_tenant ON connection_sign_ins(tenant_id);
