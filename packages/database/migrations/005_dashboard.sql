-- Dashboard support (Phase 8): stored run results and async page inspections.
-- result_json is redacted and size-capped by packages/execution before it is written.

ALTER TABLE execution_runs ADD COLUMN result_json TEXT;
ALTER TABLE execution_runs ADD COLUMN error TEXT;

CREATE TABLE IF NOT EXISTS inspections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES website_connections(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  signed_in INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running',
  result_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_inspections_tenant ON inspections(tenant_id);
