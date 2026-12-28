import { CircleAlert, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { errorText } from "../../lib/api.js";
import { Button } from "./button.js";

export function LoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex min-h-40 items-center justify-center gap-3 text-sm text-muted">
      <LoaderCircle className="size-5 animate-spin" aria-hidden />
      {label}…
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-2 px-4 py-8 text-center">
      <p className="font-semibold">{title}</p>
      {children && <p className="max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-control border border-bad/40 bg-bad/5 p-4 text-sm">
      <CircleAlert className="size-5 shrink-0 text-bad" aria-hidden />
      <p className="min-w-0 flex-1 break-words first-letter:uppercase">{typeof error === "string" ? error : errorText(error)}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  isPending: boolean;
  refetch: () => unknown;
}

/** Loading, error, empty and ready states for one query, the same way on every screen. */
export function QueryView<T>({ query, isEmpty, empty, loadingLabel, children }: {
  query: QueryLike<T>;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  loadingLabel?: string;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{isEmpty?.(query.data) ? empty : children(query.data)}</>;
  if (query.isPending && !query.error) return <LoadingState label={loadingLabel} />;
  return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
}
