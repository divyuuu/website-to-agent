import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { AiDraftPanel, type AiDraft } from "../components/ai-draft.js";
import { DefinitionEditor } from "../components/definition-editor.js";
import { DefinitionSummary } from "../components/definition-summary.js";
import { PageHeader } from "../components/page-header.js";
import { RunForm } from "../components/run-form.js";
import { Button } from "../components/ui/button.js";
import { Card, CardTitle } from "../components/ui/card.js";
import { CheckboxField, SelectField, TextField } from "../components/ui/field.js";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/states.js";
import { ApproveWebsite, SignInDialog } from "../components/website-actions.js";
import { ApiError } from "../lib/api.js";
import { draftFromInspection, emptyDefinition, issuesOf, suggestedName, type WorkflowDefinition } from "../lib/definition.js";
import {
  connectionsSchema,
  createdSchema,
  inspectionSchema,
  okSchema,
  proposedSchema,
  type Connection,
  type SiteInspection,
} from "../lib/schemas.js";
import { useSession } from "../lib/session.js";
import { cn } from "../lib/utils.js";

const STEPS = ["Website", "Page", "Task", "Review", "Run"];

function Stepper({ current }: { current: number }) {
  return (
    <ol aria-label="Progress" className="mb-6 grid grid-cols-5 gap-2">
      {STEPS.map((label, i) => (
        <li key={label} aria-current={i === current ? "step" : undefined} className="min-w-0">
          <div className={cn("mb-2 h-1 rounded-full bg-line", i < current && "bg-ok", i === current && "bg-link")} />
          <span className={cn("flex items-center gap-1 text-[13px] text-dim", i === current && "font-semibold text-text")}>
            {i < current && <Check className="size-3.5 shrink-0 text-ok" aria-hidden />}
            <span className="truncate">{label}</span>
            {i < current && <span className="sr-only">(done)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function useConnections() {
  const { request } = useSession();
  return { queryKey: ["connections"], queryFn: () => request(connectionsSchema, "/connections") };
}

function WebsiteStep({ onDone }: { onDone: (id: string) => void }) {
  const { request, me } = useSession();
  const queryClient = useQueryClient();
  const connections = useConnections();
  const [url, setUrl] = useState(me.demoSite ?? "");
  const [picked, setPicked] = useState("");
  const existing = useQuery(connections);
  const known = existing.data?.connections ?? [];
  const active = known.filter((c) => c.status === "active");
  const pending = known.filter((c) => c.status === "pending");
  const add = useMutation({
    mutationFn: async () => {
      const origin = URL.canParse(url.trim()) ? new URL(url.trim()).origin : null;
      const same = known.find((c) => c.baseUrl === origin && c.status !== "disabled");
      const id = same?.id ?? (await request(createdSchema, "/connections", { body: { baseUrl: url.trim() } })).id;
      const fresh = await queryClient.fetchQuery({ ...connections, staleTime: 0 });
      return { id, ready: fresh.connections.some((c) => c.id === id && c.status === "active") };
    },
    // A public website stays on this step, now listed as waiting for approval.
    onSuccess: ({ id, ready }) => ready && onDone(id),
  });
  const chosen = active.find((c) => c.id === (picked || active[0]?.id));
  return (
    <Card>
      <CardTitle hint="The address of a website you are allowed to automate.">Which website?</CardTitle>
      {pending.length > 0 && (
        <div className="mb-6 grid gap-4 border-b border-line pb-6">
          {pending.map((c) => (
            <ApproveWebsite key={c.id} website={c} onApproved={() => onDone(c.id)} />
          ))}
        </div>
      )}
      {active.length > 0 && (
        <div className="mb-6 flex flex-wrap items-end gap-3 border-b border-line pb-6">
          <div className="min-w-60 flex-1">
            <SelectField label="Use a connected website" value={chosen?.id} onChange={(e) => setPicked(e.target.value)}>
              {active.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.baseUrl}
                </option>
              ))}
            </SelectField>
          </div>
          <Button onClick={() => chosen && onDone(chosen.id)}>Use this website</Button>
        </div>
      )}
      <form
        className="flex flex-wrap items-start gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <div className="min-w-60 flex-1">
          <TextField
            label={active.length || pending.length ? "Or add another address" : "Website address"}
            hint={me.demoSite ? `The demo school site runs at ${me.demoSite}` : "For example https://www.example.com"}
            inputMode="url"
            required
            maxLength={500}
            value={url}
            error={add.error?.message}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
        <Button type="submit" className="mt-[29px]" variant={active.length || pending.length ? "secondary" : "primary"} loading={add.isPending}>
          Add website
        </Button>
      </form>
    </Card>
  );
}

function InspectionResultView({ page }: { page: SiteInspection }) {
  const groups: [string, string[]][] = [
    ["Text fields", page.controls.filter((c) => c.role === "textbox").map((c) => c.name)],
    ["Dropdowns", page.controls.filter((c) => c.role === "combobox").map((c) => c.name)],
    ["Buttons", page.controls.filter((c) => c.role === "button").map((c) => c.name)],
    ["Headings", page.controls.filter((c) => c.role === "heading").map((c) => c.name)],
    ["Table columns", page.tables[0]?.headers ?? []],
    ["Lists", page.lists.map((l) => `${l.item} (${l.count} items with ${l.fields.map((f) => f.name).join(", ")})`)],
  ];
  return (
    <dl className="grid gap-4 text-sm sm:grid-cols-2">
      {groups
        .filter(([, names]) => names.length)
        .map(([label, names]) => (
          <div key={label} className="min-w-0">
            <dt className="text-dim">{label}</dt>
            <dd className="mt-1 break-words">{names.slice(0, 12).join(", ")}{names.length > 12 && ` and ${names.length - 12} more`}</dd>
          </div>
        ))}
    </dl>
  );
}

interface Inspected {
  path: string;
  signIn: boolean;
  /** Null when the user skipped the inspection. */
  id: string | null;
  page: SiteInspection | null;
}
type PageChoice = Pick<Inspected, "path" | "signIn">;

function SignInChoice({ site, checked, onChange }: { site: Connection; checked: boolean; onChange: (checked: boolean) => void }) {
  const { can } = useSession();
  const [editing, setEditing] = useState(false);
  const missing = site.kind === "public" && !site.signInSavedAt;
  return (
    <div className="grid gap-2">
      <CheckboxField label={site.signInSavedAt || missing ? "Sign in first, with the saved details" : "Sign in first, with the demo site's login"} checked={checked} disabled={missing} onChange={(e) => onChange(e.target.checked)} />
      {missing && (
        <p className="text-[13px] text-dim">
          No sign-in details are saved for this website.{" "}
          {can("owner") ? (
            <button type="button" className="text-link underline underline-offset-2" onClick={() => setEditing(true)}>
              Add them
            </button>
          ) : (
            "An owner can add them on the Websites page."
          )}
        </p>
      )}
      <SignInDialog website={site} open={editing} onOpenChange={setEditing} />
    </div>
  );
}

function PageStep({ site, onBack, onDone }: { site: Connection; onBack: () => void; onDone: (result: Inspected) => void }) {
  const { request, me } = useSession();
  const [path, setPath] = useState("/");
  const [signIn, setSignIn] = useState(false);
  const [asked, setAsked] = useState<PageChoice>({ path: "/", signIn: false });
  const start = useMutation({
    mutationFn: (input: PageChoice) => request(createdSchema, "/inspections", { body: { connectionId: site.id, ...input } }),
    onMutate: setAsked,
  });
  const id = start.data?.id;
  const inspection = useQuery({
    queryKey: ["inspection", id],
    queryFn: () => request(inspectionSchema, `/inspections/${id}`),
    enabled: !!id && !start.isPending,
    refetchInterval: (q) => (q.state.data?.inspection.status === "running" ? 700 : false),
  });
  const current = start.isPending ? undefined : inspection.data?.inspection;
  const running = start.isPending || (!!id && !inspection.error && (!current || current.status === "running"));
  const page = current?.status === "succeeded" ? current.result : null;
  const failure = start.error ?? inspection.error ?? (current?.status === "failed" ? (current.error ?? "The inspection failed.") : null);

  return (
    <Card>
      <CardTitle hint={`We open the page on ${site.baseUrl} and list what a workflow can use. Nothing is changed.`}>Which page has the information?</CardTitle>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start.mutate({ path: path.trim(), signIn });
        }}
      >
        <TextField label="Page path" hint={site.baseUrl === me.demoSite ? "For the demo site, use /students" : "The part after the address, for example /products"} value={path} required maxLength={200} pattern="/.*" title="Starts with /" onChange={(e) => setPath(e.target.value)} />
        <SignInChoice site={site} checked={signIn} onChange={setSignIn} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant={page ? "secondary" : "primary"} loading={running}>
            {running ? "Inspecting" : page ? "Inspect again" : "Inspect page"}
          </Button>
        </div>
      </form>
      <div className="mt-6" aria-live="polite">
        {running && <LoadingState label="Opening the page" />}
        {!running && !!failure && <ErrorState error={failure} />}
        {!running && page && (
          <section aria-label="What we found" className="grid gap-4 rounded-control border border-line bg-raised p-4">
            <h3 className="font-semibold break-words">{page.title || page.path}</h3>
            {page.asksForSignIn && !asked.signIn && (
              <p className="text-sm text-warn">This page asks for a sign-in. Tick “Sign in first” and inspect again to see what is behind it.</p>
            )}
            {page.controls.length || page.tables.length || page.lists.length ? <InspectionResultView page={page} /> : <p className="text-sm text-muted">Nothing usable was found on this page.</p>}
          </section>
        )}
      </div>
      <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-line pt-5">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        {page ? (
          <Button onClick={() => onDone({ ...asked, id: id ?? null, page })}>Continue</Button>
        ) : (
          <Button variant="ghost" onClick={() => onDone({ path: path.startsWith("/") ? path : "/", signIn, id: null, page: null })}>
            Skip and write it by hand
          </Button>
        )}
      </div>
    </Card>
  );
}

function TaskStep({ site, inspected, definition, setDefinition, created, onCreated, onBack, onDone }: {
  site: Connection;
  inspected: Inspected;
  definition: WorkflowDefinition;
  setDefinition: (d: WorkflowDefinition) => void;
  created: { id: string; name: string } | null;
  onCreated: (created: { id: string; name: string }) => void;
  onBack: () => void;
  onDone: (aiAssisted: boolean) => void;
}) {
  const { request, me } = useSession();
  const queryClient = useQueryClient();
  const [showIssues, setShowIssues] = useState(false);
  const [ai, setAi] = useState<AiDraft | null>(null);
  const [drafting, setDrafting] = useState(false);
  const issues = issuesOf(definition);
  const propose = useMutation({
    mutationFn: async () => {
      // If proposing failed after creating, reuse that workflow instead of hitting "name already exists".
      let id = created?.name === definition.name ? created.id : null;
      if (!id) {
        id = (await request(createdSchema, "/workflows", { body: { stableName: definition.name, connectionId: site.id } })).id;
        onCreated({ id, name: definition.name });
      }
      await request(proposedSchema, `/workflows/${id}/propose`, { body: { definition, ...(ai && { aiDraftId: ai.id }) } });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["workflows"] });
      onDone(ai !== null);
    },
  });
  const existingId = propose.error instanceof ApiError && typeof propose.error.body.workflowId === "string" ? propose.error.body.workflowId : null;
  return (
    <Card>
      <CardTitle hint={inspected.page ? "We drafted these steps from the page. Check them and change what you need." : "Describe the task step by step."}>What should it do?</CardTitle>
      {me.aiDrafting && inspected.id && (
        <div className="mb-6">
          <AiDraftPanel
            inspectionId={inspected.id}
            draft={ai}
            onBusy={setDrafting}
            onDraft={(id, drafted) => {
              // A name the user typed stays; only the starting name gives way to the AI's.
              const next = definition.name === suggestedName(site, me.demoSite) || definition.name === ai?.toolName ? drafted : { ...drafted, name: definition.name };
              setAi({ id, toolName: drafted.name, definition: next, before: definition, previous: ai });
              setDefinition(next);
            }}
            onUndo={() => {
              if (ai) setDefinition(ai.before);
              setAi(ai?.previous ?? null);
            }}
          />
        </div>
      )}
      <fieldset disabled={drafting} className="grid min-w-0 gap-6">
        <TextField
          label="Tool name"
          hint="Agents see this name. Use lowercase letters, numbers and _"
          value={definition.name}
          maxLength={80}
          onChange={(e) => setDefinition({ ...definition, name: e.target.value })}
        />
        <DefinitionEditor key={ai?.id ?? "own"} definition={definition} onChange={setDefinition} page={inspected.page} suggested={ai?.definition.steps} />
        {showIssues && issues.length > 0 && (
          <div role="alert" className="rounded-control border border-bad/40 bg-bad/5 p-4 text-sm">
            <p className="font-semibold">Fix these first:</p>
            <ul className="mt-1 list-inside list-disc">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
        {propose.error && (
          <div className="grid gap-2">
            <ErrorState error={existingId ? `A workflow called ${definition.name} already exists. Choose another name, or propose a new version of it.` : propose.error} />
            {existingId && (
              <Link className="text-sm text-link underline underline-offset-2" to={`/workflows/${existingId}`}>
                Open the existing workflow
              </Link>
            )}
          </div>
        )}
      </fieldset>
      <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-line pt-5">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button
          loading={propose.isPending}
          disabled={drafting}
          onClick={() => {
            setShowIssues(true);
            if (issues.length === 0) propose.mutate();
          }}
        >
          Send for review
        </Button>
      </div>
    </Card>
  );
}

function ReviewStep({ site, definition, aiAssisted, workflowId, onDone }: { site: Connection; definition: WorkflowDefinition; aiAssisted: boolean; workflowId: string; onDone: () => void }) {
  const { request, can } = useSession();
  const queryClient = useQueryClient();
  const [agreed, setAgreed] = useState(false);
  const approve = useMutation({
    mutationFn: () => request(okSchema, `/workflows/${workflowId}/approve`, { body: { version: definition.version } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["workflows"] });
      onDone();
    },
  });
  return (
    <Card>
      <CardTitle hint="Nothing runs until an owner approves it. An approved version can never be edited.">Review {definition.name}</CardTitle>
      <DefinitionSummary definition={definition} baseUrl={site.baseUrl} aiAssisted={aiAssisted} />
      <div className="mt-6 grid gap-4 border-t border-line pt-5">
        {can("owner") ? (
          <>
            <CheckboxField label="I checked every step. It only reads information." checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            {approve.error && <ErrorState error={approve.error} />}
            <div>
              <Button disabled={!agreed} loading={approve.isPending} onClick={() => approve.mutate()}>
                Approve version {definition.version}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm">
            <span className="font-semibold">Waiting for an owner.</span> <span className="text-muted">Ask someone with an owner key to approve it on the </span>
            <Link className="text-link underline underline-offset-2" to={`/workflows/${workflowId}`}>
              workflow page
            </Link>
            .
          </p>
        )}
      </div>
    </Card>
  );
}

export function SetupScreen() {
  const { can, me } = useSession();
  const [step, setStep] = useState(0);
  // The website is read from the shared list, so approving it or saving a sign-in shows here at once.
  const [siteId, setSiteId] = useState<string | null>(null);
  const site = useQuery({ ...useConnections(), enabled: can("operator") }).data?.connections.find((c) => c.id === siteId);
  const [inspected, setInspected] = useState<Inspected | null>(null);
  const [definition, setDefinition] = useState<WorkflowDefinition>(() => emptyDefinition("search_students"));
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null);
  const [aiAssisted, setAiAssisted] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const shown = useRef(0);
  useEffect(() => {
    if (shown.current !== step) region.current?.focus();
    shown.current = step;
  }, [step]);

  if (!can("operator")) {
    return (
      <>
        <PageHeader title="New workflow" />
        <Card>
          <EmptyState title="Your key is read-only">Creating workflows needs an operator or owner key.</EmptyState>
        </Card>
      </>
    );
  }
  return (
    <>
      <PageHeader title="New workflow">Turn one task on a website into a tool that AI agents can call.</PageHeader>
      <Stepper current={step} />
      <div ref={region} tabIndex={-1} role="group" aria-label={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`} className="outline-none">
        {step === 0 && (
          <WebsiteStep
            onDone={(id) => {
              if (id !== siteId) setInspected(null);
              setSiteId(id);
              setStep(1);
            }}
          />
        )}
        {step === 1 && site && (
          <PageStep
            site={site}
            onBack={() => setStep(0)}
            onDone={(result) => {
              const name = inspected ? definition.name : suggestedName(site, me.demoSite);
              setInspected(result);
              setDefinition(
                result.page
                  ? draftFromInspection(name, result.page, result.path, result.signIn)
                  : { ...emptyDefinition(name), steps: [{ navigate: result.path }], preconditions: result.signIn ? ["authenticated_session"] : [] }
              );
              setStep(2);
            }}
          />
        )}
        {step === 2 && site && inspected && (
          <TaskStep
            site={site}
            inspected={inspected}
            definition={definition}
            setDefinition={setDefinition}
            created={created}
            onCreated={setCreated}
            onBack={() => setStep(1)}
            onDone={(withAi) => {
              setAiAssisted(withAi);
              setStep(3);
            }}
          />
        )}
        {step === 3 && site && created && <ReviewStep site={site} definition={definition} aiAssisted={aiAssisted} workflowId={created.id} onDone={() => setStep(4)} />}
        {step === 4 && created && (
          <Card>
            <CardTitle hint={`This is the same call an AI agent makes.${site && site.baseUrl === me.demoSite ? " On the demo site, try STU-001." : ""}`}>Try {definition.name}</CardTitle>
            <RunForm workflowId={created.id} inputs={definition.inputs} onSuccess={() => setSucceeded(true)} />
            <div className="mt-6 flex flex-wrap gap-3 border-t border-line pt-5">
              <Button asChild variant={succeeded ? "primary" : "secondary"}>
                <Link to="/connect">Connect an agent</Link>
              </Button>
              <Button asChild variant="ghost">
                <Link to={`/workflows/${created.id}`}>Open workflow</Link>
              </Button>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
