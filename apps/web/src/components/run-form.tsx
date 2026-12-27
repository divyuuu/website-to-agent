import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { formatDuration, humanize } from "../lib/format.js";
import { runResponseSchema } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";
import type { WorkflowDefinition } from "../lib/definition.js";
import { ResultView } from "./result-view.js";
import { StatusBadge } from "./ui/badge.js";
import { Button } from "./ui/button.js";
import { TextField } from "./ui/field.js";
import { ErrorState } from "./ui/states.js";

/** Runs the live version of a workflow and shows the answer an agent would get. */
export function RunForm({ workflowId, inputs, onSuccess }: { workflowId: string; inputs: WorkflowDefinition["inputs"]; onSuccess?: () => void }) {
  const { request } = useSession();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const run = useMutation({
    mutationFn: () =>
      request(runResponseSchema, "/executions", {
        body: { workflowId, inputs: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "")) },
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["executions"] });
      if (data.ok) onSuccess?.();
    },
  });

  return (
    <div className="grid gap-5">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {Object.entries(inputs).map(([name, def]) => (
            <TextField
              key={name}
              label={`${humanize(name)}${def.required ? "" : " (optional)"}`}
              required={def.required}
              maxLength={def.maxLength}
              value={values[name] ?? ""}
              onChange={(e) => setValues({ ...values, [name]: e.target.value })}
            />
          ))}
        </div>
        <div>
          <Button type="submit" loading={run.isPending}>
            {run.isPending ? "Running" : "Run workflow"}
          </Button>
        </div>
      </form>
      {run.error && <ErrorState error={run.error} />}
      {run.data && (
        <section aria-label="Run result" className="min-w-0 border-t border-line pt-5">
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-muted">
            <StatusBadge status={run.data.status} />
            <span>
              Version {run.data.version} · {formatDuration(run.data.durationMs)}
            </span>
            <Link className="text-link underline underline-offset-2" to={`/runs/${run.data.executionId}`}>
              Open run details
            </Link>
          </div>
          {run.data.error && <p className="text-sm break-words text-bad">{run.data.error}</p>}
          {run.data.extracted && <ResultView result={run.data.extracted} />}
        </section>
      )}
    </div>
  );
}
