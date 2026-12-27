-- Per-version approval lifecycle (Phase 7, P7-5 / AUDIT B6).
-- Each workflow version now carries its own status: proposed -> approved | rejected.
-- The workflow row keeps a summary status (draft | proposed | approved | rejected)
-- or 'disabled' (kill switch). MCP and the API serve the highest approved version.

ALTER TABLE workflow_versions ADD COLUMN status TEXT NOT NULL DEFAULT 'proposed';
ALTER TABLE workflow_versions ADD COLUMN approved_at TEXT;

-- Before 004 a newer version could only be proposed after the previous one was
-- rejected, so every version below the latest was rejected.
UPDATE workflow_versions
SET status = 'rejected'
WHERE version < (
  SELECT MAX(v2.version) FROM workflow_versions v2 WHERE v2.workflow_id = workflow_versions.workflow_id
);

-- The latest version follows the old workflow-level status. A disabled workflow
-- counts as approved only if an approval was audited for it; otherwise it goes
-- back to proposed (it still needs an owner approval before it can run).
UPDATE workflow_versions
SET status = (
  SELECT CASE
    WHEN w.status IN ('approved', 'proposed', 'rejected') THEN w.status
    WHEN w.status = 'disabled' AND EXISTS (
      SELECT 1 FROM audit_events a
      WHERE a.tenant_id = w.tenant_id AND a.target = w.id AND a.action = 'workflow.approve'
    ) THEN 'approved'
    ELSE 'proposed'
  END
  FROM workflows w WHERE w.id = workflow_versions.workflow_id
)
WHERE version = (
  SELECT MAX(v2.version) FROM workflow_versions v2 WHERE v2.workflow_id = workflow_versions.workflow_id
);

-- Backfill who approved and when, from the audit log where possible.
UPDATE workflow_versions
SET approved_by = COALESCE(
      approved_by,
      (SELECT a.actor FROM audit_events a
       WHERE a.tenant_id = workflow_versions.tenant_id AND a.target = workflow_versions.workflow_id
         AND a.action = 'workflow.approve'
       ORDER BY a.created_at DESC LIMIT 1),
      'migration-004'
    ),
    approved_at = COALESCE(
      (SELECT a.created_at FROM audit_events a
       WHERE a.tenant_id = workflow_versions.tenant_id AND a.target = workflow_versions.workflow_id
         AND a.action = 'workflow.approve'
       ORDER BY a.created_at DESC LIMIT 1),
      created_at
    )
WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS idx_versions_workflow_status ON workflow_versions(workflow_id, status, version);
