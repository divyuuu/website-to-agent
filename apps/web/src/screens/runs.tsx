import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { PageHeader } from "../components/page-header.js";
import { ResultView } from "../components/result-view.js";
import { StatusBadge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import { Card, CardTitle } from "../components/ui/card.js";
import { SelectField } from "../components/ui/field.js";
import { EmptyState, ErrorState, QueryView } from "../components/ui/states.js";
import { Table, Td, Th } from "../components/ui/table.js";
import { formatDate, formatDuration, statusLabel } from "../lib/format.js";
import { executionDetailSchema, executionsPageSchema, workflowsSchema } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";

const STATUSES = ["succeeded", "failed", "timed_out", "blocked_for_auth", "running"];

export function RunsScreen() {
  const { request } = useSession();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const workflow = params.get("workflow") ?? "";
  const setFilter = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const workflows = useQuery({ queryKey: ["workflows"], queryFn: () => request(workflowsSchema, "/workflows") });
  const query = useInfiniteQuery({
    queryKey: ["executions", status, workflow],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: "25" });
      if (status) q.set("status", status);
      if (workflow) q.set("workflowId", workflow);
      if (pageParam) q.set("before", String(pageParam));
      return request(executionsPageSchema, `/executions?${q}`);
    },
    getNextPageParam: (last) => last.nextBefore,
  });
  const filtered = !!(status || workflow);
  return (
    <>
      <PageHeader title="Run history">Every run, from the dashboard, the API and your agents.</PageHeader>
      <Card>
        <div className="mb-5 grid gap-3 sm:max-w-lg sm:grid-cols-2">
          <SelectField label="Workflow" value={workflow} onChange={(e) => setFilter("workflow", e.target.value)}>
            <option value="">All workflows</option>
            {workflows.data?.workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.stableName}
              </option>
            ))}
          </SelectField>
          <SelectField label="Status" value={status} onChange={(e) => setFilter("status", e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </SelectField>
        </div>
        <QueryView
          query={query}
          isEmpty={(d) => d.pages[0].executions.length === 0}
          empty={
            filtered ? (
              <EmptyState title="No runs match these filters" action={<Button variant="secondary" onClick={() => setParams({}, { replace: true })}>Clear filters</Button>} />
            ) : (
              <EmptyState title="No runs yet">Run a workflow, or let an agent call it. Results appear here.</EmptyState>
            )
          }
        >
          {({ pages }) => (
            <>
              <Table label="Runs">
                <thead>
                  <tr>
                    <Th>Started</Th>
                    <Th className="hidden sm:table-cell">Workflow</Th>
                    <Th>Status</Th>
                    <Th className="hidden sm:table-cell">Duration</Th>
                  </tr>
                </thead>
                <tbody>
                  {pages.flatMap((p) => p.executions).map((run) => (
                    <tr key={run.id}>
                      <Td>
                        <Link className="text-link underline-offset-2 hover:underline" to={`/runs/${run.id}`}>
                          {formatDate(run.createdAt)}
                        </Link>
                      </Td>
                      <Td className="hidden break-all sm:table-cell">
                        {run.workflowName ?? "Deleted workflow"}
                        {run.version && <span className="text-dim"> v{run.version}</span>}
                      </Td>
                      <Td>
                        <StatusBadge status={run.status} />
                      </Td>
                      <Td className="hidden sm:table-cell">{formatDuration(run.durationMs)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              {query.error && <ErrorState error={query.error} />}
              {query.hasNextPage && (
                <div className="mt-5 text-center">
                  <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                    Load older runs
                  </Button>
                </div>
              )}
            </>
          )}
        </QueryView>
      </Card>
    </>
  );
}

export function RunDetailScreen() {
  const { id = "" } = useParams();
  const { request } = useSession();
  const query = useQuery({
    queryKey: ["executions", "detail", id],
    queryFn: () => request(executionDetailSchema, `/executions/${id}`),
    refetchInterval: (q) => (q.state.data?.execution.status === "running" ? 1500 : false),
  });
  return (
    <>
      <PageHeader
        title="Run details"
        actions={
          <Button asChild variant="secondary">
            <Link to="/runs">All runs</Link>
          </Button>
        }
      />
      <QueryView query={query}>
        {({ execution: run }) => (
          <div className="grid gap-6">
            <Card>
              <dl className="grid grid-cols-2 gap-5 text-sm sm:grid-cols-4">
                <div className="min-w-0">
                  <dt className="mb-1 text-dim">Workflow</dt>
                  <dd className="break-all">
                    {run.workflowId ? (
                      <Link className="text-link underline-offset-2 hover:underline" to={`/workflows/${run.workflowId}`}>
                        {run.workflowName}
                      </Link>
                    ) : (
                      "Deleted workflow"
                    )}
                    {run.version && ` v${run.version}`}
                  </dd>
                </div>
                <div>
                  <dt className="mb-1 text-dim">Status</dt>
                  <dd>
                    <StatusBadge status={run.status} />
                  </dd>
                </div>
                <div>
                  <dt className="mb-1 text-dim">Started</dt>
                  <dd>{formatDate(run.createdAt)}</dd>
                </div>
                <div>
                  <dt className="mb-1 text-dim">Duration</dt>
                  <dd>{formatDuration(run.durationMs)}</dd>
                </div>
              </dl>
            </Card>
            <Card>
              <CardTitle>{run.error ? "What went wrong" : "Result"}</CardTitle>
              {run.error ? (
                <p className="text-sm break-words text-bad">{run.error}</p>
              ) : run.result ? (
                <ResultView result={run.result} />
              ) : (
                <p className="text-sm text-muted">{run.status === "running" ? "This run has not finished yet." : "No result was stored for this run."}</p>
              )}
            </Card>
          </div>
        )}
      </QueryView>
    </>
  );
}
