import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { DefinitionEditor } from "../components/definition-editor.js";
import { WaitingForApproval } from "../components/website-actions.js";
import { DefinitionSummary } from "../components/definition-summary.js";
import { PageHeader } from "../components/page-header.js";
import { RunForm } from "../components/run-form.js";
import { StatusBadge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import { Card, CardTitle } from "../components/ui/card.js";
import { ConfirmDialog } from "../components/ui/dialog.js";
import { CheckboxField, SelectField } from "../components/ui/field.js";
import { EmptyState, ErrorState, QueryView } from "../components/ui/states.js";
import { diffDefinitions, emptyDefinition, issuesOf, workflowDefinitionSchema, type WorkflowDefinition } from "../lib/definition.js";
import { formatDate } from "../lib/format.js";
import { okSchema, proposedSchema, workflowDetailSchema, type Version, type WorkflowDetail } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";
import { cn } from "../lib/utils.js";

function useWorkflow(id: string) {
  const { request } = useSession();
  return useQuery({ queryKey: ["workflows", id], queryFn: () => request(workflowDetailSchema, `/workflows/${id}`) });
}

function VersionDiff({ versions }: { versions: Version[] }) {
  const newest = versions[versions.length - 1].version;
  const [from, setFrom] = useState(versions[versions.length - 2].version);
  const [to, setTo] = useState(newest);
  const find = (n: number) => versions.find((v) => v.version === n)?.definition;
  const lines = diffDefinitions(find(from), find(to));
  const changed = lines.some((l) => l.kind !== "same");
  const options = versions.map((v) => (
    <option key={v.version} value={v.version}>
      Version {v.version}
    </option>
  ));
  return (
    <Card>
      <CardTitle>Compare versions</CardTitle>
      <div className="mb-4 grid max-w-md grid-cols-2 gap-3">
        <SelectField label="From" value={from} onChange={(e) => setFrom(Number(e.target.value))}>
          {options}
        </SelectField>
        <SelectField label="To" value={to} onChange={(e) => setTo(Number(e.target.value))}>
          {options}
        </SelectField>
      </div>
      {changed ? (
        <pre className="max-h-120 overflow-auto rounded-control border border-line bg-bg py-3 font-mono text-[13px] leading-relaxed" tabIndex={0} role="region" aria-label="Changes">
          {lines.map((line, i) => (
            <div key={i} className={cn("px-3", line.kind === "added" && "bg-ok/10 text-ok", line.kind === "removed" && "bg-bad/10 text-bad")}>
              {line.kind === "added" ? "+ " : line.kind === "removed" ? "- " : "  "}
              {line.text}
            </div>
          ))}
        </pre>
      ) : (
        <p className="text-sm text-muted">These versions are identical.</p>
      )}
    </Card>
  );
}

function ReviewCard({ detail, version }: { detail: WorkflowDetail; version: Version }) {
  const { request, can } = useSession();
  const queryClient = useQueryClient();
  const [agreed, setAgreed] = useState(false);
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      request(okSchema, `/workflows/${detail.workflow.id}/${decision}`, { body: { version: version.version } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["workflows"] }),
  });
  return (
    <Card aria-label="Version in review" className="border-warn/40">
      <CardTitle hint={detail.workflow.liveVersion ? `Version ${detail.workflow.liveVersion} keeps running until this one is approved.` : "Nothing runs until an owner approves it."}>
        Version {version.version} is waiting for review
      </CardTitle>
      <DefinitionSummary definition={version.definition} baseUrl={detail.workflow.baseUrl} />
      <div className="mt-6 grid gap-4 border-t border-line pt-5">
        {can("owner") ? (
          <>
            <CheckboxField label="I checked every step. It only reads information." checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            {decide.error && <ErrorState error={decide.error} />}
            <div className="flex flex-wrap gap-3">
              <Button disabled={!agreed} loading={decide.isPending && decide.variables === "approve"} onClick={() => decide.mutate("approve")}>
                Approve version {version.version}
              </Button>
              <Button variant="danger" loading={decide.isPending && decide.variables === "reject"} onClick={() => decide.mutate("reject")}>
                Reject
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">Only an owner can approve or reject it.</p>
        )}
      </div>
    </Card>
  );
}

function KillSwitch({ detail }: { detail: WorkflowDetail }) {
  const { request } = useSession();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<"workflows" | "connections" | null>(null);
  const { workflow } = detail;
  const toggle = useMutation({
    mutationFn: ({ kind, action }: { kind: "workflows" | "connections"; action: "enable" | "disable" }) =>
      request(okSchema, `/${kind}/${kind === "workflows" ? workflow.id : workflow.connectionId}/${action}`, { body: {} }),
    onSuccess: () => setTarget(null),
    onSettled: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["workflows"] }), queryClient.invalidateQueries({ queryKey: ["connections"] })]);
    },
  });
  const site = { disabled: "is disabled for all its workflows", pending: "is waiting for approval" }[workflow.connectionStatus] ?? "is enabled";
  const row = (kind: "workflows" | "connections", label: string, status: string) => (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-0 text-sm break-words">{label}</p>
      {status === "disabled" ? (
        <Button variant="secondary" size="sm" loading={toggle.isPending} onClick={() => toggle.mutate({ kind, action: "enable" })}>
          Enable {kind === "workflows" ? "workflow" : "website"}
        </Button>
      ) : (
        <Button variant="danger" size="sm" onClick={() => setTarget(kind)}>
          Disable {kind === "workflows" ? "workflow" : "website"}
        </Button>
      )}
    </div>
  );
  return (
    <Card>
      <CardTitle hint="Agents lose access immediately. You can enable it again at any time.">Kill switch</CardTitle>
      <div className="grid gap-4">
        {row("workflows", `This workflow is ${workflow.status === "disabled" ? "disabled" : "enabled"}.`, workflow.status)}
        {row("connections", `${workflow.baseUrl} ${site}.`, workflow.connectionStatus)}
        {toggle.error && !target && <ErrorState error={toggle.error} />}
      </div>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={target === "connections" ? "Disable this website?" : `Disable ${workflow.stableName}?`}
        description={target === "connections" ? `Every workflow on ${workflow.baseUrl} stops working for agents.` : "Agents can no longer see or call this tool."}
        confirmLabel="Disable"
        loading={toggle.isPending}
        error={toggle.error?.message}
        onConfirm={() => target && toggle.mutate({ kind: target, action: "disable" })}
      />
    </Card>
  );
}

function Detail({ detail }: { detail: WorkflowDetail }) {
  const { can } = useSession();
  const { workflow, versions } = detail;
  const live = versions.find((v) => v.version === workflow.liveVersion);
  const pending = versions.find((v) => v.version === workflow.pendingVersion);
  const liveDefinition = live && workflowDefinitionSchema.safeParse(live.definition);
  const waiting = workflow.connectionStatus === "pending";
  const blocked = workflow.status === "disabled" || workflow.connectionStatus !== "active";
  return (
    <>
      <PageHeader
        title={workflow.stableName}
        actions={
          <>
            {can("operator") && !pending && workflow.status !== "disabled" && (
              <Button asChild variant="secondary">
                <Link to={`/workflows/${workflow.id}/propose`}>Propose new version</Link>
              </Button>
            )}
            <Button asChild variant="ghost">
              <Link to={`/runs?workflow=${workflow.id}`}>Run history</Link>
            </Button>
          </>
        }
      >
        <span className="flex flex-wrap items-center gap-3">
          <StatusBadge status={workflow.status} />
          <span className="min-w-0 text-sm break-words">{workflow.baseUrl}</span>
        </span>
      </PageHeader>
      <div className="grid gap-6">
        {waiting && <WaitingForApproval baseUrl={workflow.baseUrl} />}
        {pending && workflow.status !== "disabled" && <ReviewCard key={`review-${pending.version}`} detail={detail} version={pending} />}
        {live && (
          <Card>
            <CardTitle hint={live.approvedAt ? `Approved ${formatDate(live.approvedAt)}` : undefined}>Live: version {live.version}</CardTitle>
            <DefinitionSummary definition={live.definition} baseUrl={workflow.baseUrl} />
          </Card>
        )}
        {versions.length === 0 && (
          <Card>
            <EmptyState title="Nothing proposed yet">This workflow has no steps. Propose its first version to continue.</EmptyState>
          </Card>
        )}
        {liveDefinition?.success && can("operator") && (
          <Card>
            <CardTitle hint={waiting ? "It can run once the website is approved." : blocked ? "It is disabled, so it cannot run right now." : "Runs the live version, exactly as an agent would."}>Run it</CardTitle>
            {!blocked && <RunForm workflowId={workflow.id} inputs={liveDefinition.data.inputs} />}
          </Card>
        )}
        {versions.length > 0 && (
          <Card>
            <CardTitle>Versions</CardTitle>
            <ul className="divide-y divide-line">
              {[...versions].reverse().map((v) => (
                <li key={v.version} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm first:pt-0 last:pb-0">
                  <span className="font-medium">Version {v.version}</span>
                  <StatusBadge status={v.status} label={v.version === workflow.liveVersion ? "Live" : undefined} />
                  <span className="text-muted">Proposed {formatDate(v.createdAt)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {versions.length > 1 && <VersionDiff key={`diff-${versions.length}`} versions={versions} />}
        {can("owner") && <KillSwitch detail={detail} />}
      </div>
    </>
  );
}

export function WorkflowDetailScreen() {
  const { id = "" } = useParams();
  const query = useWorkflow(id);
  return <QueryView query={query}>{(detail) => <Detail detail={detail} />}</QueryView>;
}

function ProposeForm({ detail }: { detail: WorkflowDetail }) {
  const { request } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { workflow, versions } = detail;
  const next = Math.max(0, ...versions.map((v) => v.version)) + 1;
  const [definition, setDefinition] = useState<WorkflowDefinition>(() => {
    const base = versions.find((v) => v.version === workflow.liveVersion) ?? versions[versions.length - 1];
    const parsed = workflowDefinitionSchema.safeParse(base?.definition);
    return parsed.success ? { ...parsed.data, version: next } : emptyDefinition(workflow.stableName, next);
  });
  const [showIssues, setShowIssues] = useState(false);
  const issues = issuesOf(definition);
  const propose = useMutation({
    mutationFn: () => request(proposedSchema, `/workflows/${workflow.id}/propose`, { body: { definition } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["workflows"] });
      void navigate(`/workflows/${workflow.id}`);
    },
  });
  return (
    <>
      <PageHeader title={`New version of ${workflow.stableName}`}>
        {workflow.liveVersion ? `Version ${workflow.liveVersion} keeps running until an owner approves version ${next}.` : `This will be version ${next}.`}
      </PageHeader>
      <Card>
        <DefinitionEditor definition={definition} onChange={setDefinition} />
        <div className="mt-6 grid gap-4 border-t border-line pt-5">
          {showIssues && issues.length > 0 && <ErrorState error={issues.join(". ")} />}
          {propose.error && <ErrorState error={propose.error} />}
          <div className="flex flex-wrap justify-between gap-3">
            <Button asChild variant="secondary">
              <Link to={`/workflows/${workflow.id}`}>Cancel</Link>
            </Button>
            <Button
              loading={propose.isPending}
              onClick={() => {
                setShowIssues(true);
                if (issues.length === 0) propose.mutate();
              }}
            >
              Send for review
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}

export function ProposeVersionScreen() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const query = useWorkflow(id);
  if (!can("operator")) return <EmptyState title="Your key is read-only">Proposing versions needs an operator or owner key.</EmptyState>;
  return <QueryView query={query}>{(detail) => <ProposeForm detail={detail} />}</QueryView>;
}
