/**
 * Approval lifecycle.
 *
 * Each workflow *version* moves proposed -> approved | rejected and is then immutable.
 * A workflow can have many versions; the highest approved version is the one that runs
 * ("live"), and at most one version can be waiting for review ("pending").
 *
 * The workflow row keeps a summary status for lists and filters, plus the
 * 'disabled' kill switch, which overrides everything until an owner re-enables it.
 */
export type VersionStatus = "proposed" | "approved" | "rejected";
export type WorkflowStatus = "draft" | "proposed" | "approved" | "rejected" | "disabled";

const VERSION_TRANSITIONS: Record<VersionStatus, VersionStatus[]> = {
  proposed: ["approved", "rejected"],
  approved: [],
  rejected: [],
};

export function isVersionStatus(raw: unknown): raw is VersionStatus {
  return raw === "proposed" || raw === "approved" || raw === "rejected";
}

export function canTransition(from: VersionStatus, to: VersionStatus): boolean {
  return VERSION_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: VersionStatus, to: VersionStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid transition: ${from} -> ${to}`);
  }
}

export interface VersionState {
  version: number;
  status: VersionStatus;
}

/** Highest approved version, or null. */
export function liveVersion(versions: VersionState[]): number | null {
  const approved = versions.filter((v) => v.status === "approved").map((v) => v.version);
  return approved.length ? Math.max(...approved) : null;
}

/** The version waiting for review, or null. */
export function pendingVersion(versions: VersionState[]): number | null {
  const pending = versions.filter((v) => v.status === "proposed").map((v) => v.version);
  return pending.length ? Math.max(...pending) : null;
}

/**
 * Summary status of a workflow that is not disabled:
 * approved if any version is live, otherwise the status of the latest version,
 * or draft when nothing was proposed yet.
 */
export function summarizeStatus(versions: VersionState[]): Exclude<WorkflowStatus, "disabled"> {
  if (liveVersion(versions) !== null) return "approved";
  if (versions.length === 0) return "draft";
  const latest = versions.reduce((a, b) => (b.version > a.version ? b : a));
  return latest.status;
}
