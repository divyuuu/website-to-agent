/** The API sends SQLite UTC timestamps ("2026-12-28 10:00:00"). */
export function parseUtc(value: string): Date {
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`);
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatDate(value: string): string {
  const date = parseUtc(value);
  return Number.isNaN(date.getTime()) ? value : dateTime.format(date);
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "–";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** "student_id" → "Student id" */
export function humanize(name: string): string {
  const text = name.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const STATUS_LABELS: Record<string, string> = {
  timed_out: "Timed out",
  blocked_for_auth: "Sign-in failed",
  proposed: "Waiting for review",
  pending: "Waiting for approval",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? humanize(status);
}
