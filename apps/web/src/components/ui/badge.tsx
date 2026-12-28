import { cn } from "../../lib/utils.js";
import { statusLabel } from "../../lib/format.js";

const TONES: Record<string, string> = {
  approved: "border-ok/40 text-ok",
  succeeded: "border-ok/40 text-ok",
  active: "border-ok/40 text-ok",
  proposed: "border-warn/40 text-warn",
  pending: "border-warn/40 text-warn",
  running: "border-link/40 text-link",
  timed_out: "border-warn/40 text-warn",
  rejected: "border-bad/40 text-bad",
  failed: "border-bad/40 text-bad",
  blocked_for_auth: "border-bad/40 text-bad",
  disabled: "border-bad/40 text-bad",
  revoked: "border-bad/40 text-bad",
};

/** Status is always written out, never shown by color alone. */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <span
      className={cn(
        "badge inline-flex items-center rounded-full border border-line-strong px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-muted",
        TONES[status]
      )}
    >
      {label ?? statusLabel(status)}
    </span>
  );
}
