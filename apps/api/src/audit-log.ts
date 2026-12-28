import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** Appends one audit entry. Entries are never changed or deleted. */
export function audit(db: DatabaseSync, tenantId: string, who: string, action: string, target: string): void {
  db.prepare("INSERT INTO audit_events (id, tenant_id, actor, action, target) VALUES (?, ?, ?, ?, ?)").run(
    randomUUID(),
    tenantId,
    who,
    action,
    target
  );
}
