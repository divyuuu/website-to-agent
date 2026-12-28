import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import {
  STEP_LABELS,
  issuesOf,
  kindOf,
  listStep,
  newStep,
  syncDefinition,
  toName,
  toNameWhileTyping,
  workflowDefinitionSchema,
  type StepKind,
  type WorkflowDefinition,
  type WorkflowStep,
} from "../lib/definition.js";
import type { SiteInspection } from "../lib/schemas.js";
import { StatusBadge } from "./ui/badge.js";
import { Button } from "./ui/button.js";
import { CheckboxField, SelectField, TextAreaField, TextField } from "./ui/field.js";
import { Tabs } from "./ui/tabs.js";

type Locator = { role: string; name: string };
const ROLES: [string, string][] = [
  ["heading", "Heading"],
  ["button", "Button"],
  ["link", "Link"],
  ["textbox", "Text field"],
  ["combobox", "Dropdown"],
];

interface EditorProps {
  definition: WorkflowDefinition;
  onChange: (definition: WorkflowDefinition) => void;
  /** Suggests element names found on the inspected page. */
  page?: SiteInspection | null;
  /** Steps an AI wrote; a step loses its mark as soon as a person changes it. */
  suggested?: WorkflowStep[];
}

function LocatorFields({ locator, roles, page, onChange }: { locator: Locator; roles: string[]; page?: SiteInspection | null; onChange: (l: Locator) => void }) {
  const listId = useId();
  const options = (page?.controls ?? []).filter((c) => c.role === locator.role);
  return (
    <>
      {roles.length > 1 && (
        <SelectField label="Element type" value={locator.role} onChange={(e) => onChange({ role: e.target.value, name: "" })}>
          {ROLES.filter(([role]) => roles.includes(role)).map(([role, label]) => (
            <option key={role} value={role}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label="Element name"
        list={options.length ? listId : undefined}
        value={locator.name}
        maxLength={120}
        placeholder={options[0]?.name ?? "The text people see"}
        onChange={(e) => onChange({ ...locator, name: e.target.value })}
      />
      {options.length > 0 && (
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o.name} value={o.name} />
          ))}
        </datalist>
      )}
    </>
  );
}

function InputNameField({ valueFrom, onChange }: { valueFrom: string; onChange: (valueFrom: string) => void }) {
  return (
    <TextField
      label="Input name"
      hint="What the agent has to provide"
      value={valueFrom.replace("inputs.", "")}
      onChange={(e) => onChange(`inputs.${toNameWhileTyping(e.target.value)}`)}
    />
  );
}

function ExtractFields({ step, onChange }: { step: Extract<WorkflowStep, { extract: unknown }>; onChange: (s: WorkflowStep) => void }) {
  const columns = step.extract.columns ?? Object.fromEntries(step.extract.fields.map((f) => [f, ""]));
  const entries = Object.entries(columns);
  const update = (next: [string, string][]) => {
    const unique = Object.fromEntries(next);
    onChange({ extract: { fields: Object.keys(unique), columns: unique } });
  };
  return (
    <fieldset className="grid gap-3 sm:col-span-2">
      <legend className="mb-2 text-sm font-medium">Columns to read</legend>
      {entries.map(([field, header], i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <div className="min-w-40 flex-1">
            <TextField
              label={`Column ${i + 1} header on the page`}
              value={header}
              maxLength={120}
              onChange={(e) => {
                const taken = entries.filter((_, j) => j !== i).map(([f]) => f);
                let name = toName(e.target.value, `column_${i + 1}`);
                while (taken.includes(name)) name += "_2";
                update(entries.map((entry, j) => (j === i ? [name, e.target.value] : entry)));
              }}
            />
          </div>
          <p className="min-w-28 pb-2.5 text-[13px] text-dim">
            Returned as <code className="text-muted">{field}</code>
          </p>
          <Button variant="ghost" size="icon" aria-label={`Remove column ${i + 1}`} disabled={entries.length === 1} onClick={() => update(entries.filter((_, j) => j !== i))}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      <div>
        <Button
          variant="secondary"
          size="sm"
          disabled={entries.length >= 20}
          onClick={() => {
            let n = entries.length + 1;
            while (`column_${n}` in columns) n++;
            update([...entries, [`column_${n}`, ""]]);
          }}
        >
          <Plus className="size-4" aria-hidden />
          Add column
        </Button>
      </div>
    </fieldset>
  );
}

function ListFields({ step, page, onChange }: { step: Extract<WorkflowStep, { extractList: unknown }>; page?: SiteInspection | null; onChange: (s: WorkflowStep) => void }) {
  const { item, fields, limit } = step.extractList;
  const entries = Object.entries(fields);
  const found = (page?.lists ?? []).filter((l) => l.fields.length > 0);
  const set = (next: Partial<typeof step.extractList>) => onChange({ extractList: { ...step.extractList, ...next } });
  const setEntry = (index: number, entry: [string, string]) => set({ fields: Object.fromEntries(entries.map((e, i) => (i === index ? entry : e))) });
  return (
    <>
      {found.length > 0 && (
        <SelectField
          label="Lists found on the page"
          value={found.findIndex((l) => l.item === item)}
          onChange={(e) => {
            const list = found[Number(e.target.value)];
            if (list) onChange(listStep(list));
          }}
        >
          <option value={-1}>Written by hand</option>
          {found.map((l, i) => (
            <option key={l.item} value={i}>
              {l.item} ({l.count} items)
            </option>
          ))}
        </SelectField>
      )}
      <TextField label="Each item" hint="CSS selector, for example .quote" value={item} maxLength={200} onChange={(e) => set({ item: e.target.value })} />
      <TextField label="Read at most" hint="Items, 1 to 200" type="number" min={1} max={200} value={limit || ""} onChange={(e) => set({ limit: Number(e.target.value) })} />
      <fieldset className="grid gap-3 sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">Fields to read from each item</legend>
        {entries.map(([name, selector], i) => (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <div className="min-w-32 flex-1">
              <TextField
                label={`Field ${i + 1} name`}
                value={name}
                onChange={(e) => {
                  let next = toNameWhileTyping(e.target.value);
                  while (entries.some(([other], j) => j !== i && other === next)) next += "_2";
                  setEntry(i, [next, selector]);
                }}
              />
            </div>
            <div className="min-w-40 flex-[2]">
              <TextField label={`Field ${i + 1} CSS selector`} value={selector} maxLength={200} onChange={(e) => setEntry(i, [name, e.target.value])} />
            </div>
            <Button variant="ghost" size="icon" aria-label={`Remove field ${i + 1}`} disabled={entries.length === 1} onClick={() => set({ fields: Object.fromEntries(entries.filter((_, j) => j !== i)) })}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        <div>
          <Button
            variant="secondary"
            size="sm"
            disabled={entries.length >= 20}
            onClick={() => {
              let n = entries.length + 1;
              while (`field_${n}` in fields) n++;
              set({ fields: { ...fields, [`field_${n}`]: "" } });
            }}
          >
            <Plus className="size-4" aria-hidden />
            Add field
          </Button>
        </div>
      </fieldset>
    </>
  );
}

function StepFields({ step, page, onChange }: { step: WorkflowStep; page?: SiteInspection | null; onChange: (step: WorkflowStep) => void }) {
  if ("navigate" in step) {
    return <TextField label="Page path" hint="Starts with /. For a part the agent fills in, write {name}: /tag/{tag}/" value={step.navigate} maxLength={200} onChange={(e) => onChange({ navigate: e.target.value })} />;
  }
  if ("fill" in step) {
    return (
      <>
        <LocatorFields locator={step.fill.locator} roles={["textbox"]} page={page} onChange={(locator) => onChange({ fill: { ...step.fill, locator } })} />
        <InputNameField valueFrom={step.fill.valueFrom} onChange={(valueFrom) => onChange({ fill: { ...step.fill, valueFrom } })} />
      </>
    );
  }
  if ("select" in step) {
    return (
      <>
        <LocatorFields locator={step.select.locator} roles={["combobox"]} page={page} onChange={(locator) => onChange({ select: { ...step.select, locator } })} />
        <InputNameField valueFrom={step.select.valueFrom} onChange={(valueFrom) => onChange({ select: { ...step.select, valueFrom } })} />
      </>
    );
  }
  if ("click" in step) {
    return <LocatorFields locator={step.click.locator} roles={["button", "link"]} page={page} onChange={(locator) => onChange({ click: { locator } })} />;
  }
  if ("assert" in step) {
    return <LocatorFields locator={step.assert.locator} roles={ROLES.map(([r]) => r)} page={page} onChange={(locator) => onChange({ assert: { locator } })} />;
  }
  if ("waitFor" in step) {
    return (
      <LocatorFields
        locator={step.waitFor.locator ?? { role: "heading", name: "" }}
        roles={ROLES.map(([r]) => r)}
        page={page}
        onChange={(locator) => onChange({ waitFor: { ...step.waitFor, locator } })}
      />
    );
  }
  if ("extractList" in step) return <ListFields step={step} page={page} onChange={onChange} />;
  return <ExtractFields step={step} onChange={onChange} />;
}

function StepList({ definition, onChange, page, suggested = [] }: EditorProps) {
  const [adding, setAdding] = useState<StepKind>("click");
  const setSteps = (steps: WorkflowStep[]) => onChange(syncDefinition({ ...definition, steps }));
  const { steps } = definition;
  const fromAi = new Set(suggested.map((s) => JSON.stringify(s)));
  const move = (from: number, to: number) => {
    const next = [...steps];
    next.splice(to, 0, ...next.splice(from, 1));
    setSteps(next);
  };
  return (
    <div className="grid gap-4">
      <CheckboxField
        label="Sign in to the website first"
        checked={definition.preconditions.includes("authenticated_session")}
        onChange={(e) => onChange({ ...definition, preconditions: e.target.checked ? ["authenticated_session"] : [] })}
      />
      <ol className="grid gap-3">
        {steps.map((step, i) => (
          <li key={i} className="min-w-0 rounded-control border border-line bg-raised p-4" aria-label={`Step ${i + 1}: ${STEP_LABELS[kindOf(step)]}`}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-sm font-semibold">
                  {i + 1}. {STEP_LABELS[kindOf(step)]}
                </h3>
                {fromAi.has(JSON.stringify(step)) && <StatusBadge status="running" label="AI suggestion" />}
              </div>
              <div className="flex shrink-0">
                <Button variant="ghost" size="icon" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                  <ArrowUp className="size-4" aria-hidden />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, i + 1)}>
                  <ArrowDown className="size-4" aria-hidden />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Remove step ${i + 1}`} disabled={steps.length === 1} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <StepFields step={step} page={page} onChange={(next) => setSteps(steps.map((s, j) => (j === i ? next : s)))} />
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-52 flex-1 sm:max-w-72">
          <SelectField label="Add a step" value={adding} onChange={(e) => setAdding(e.target.value as StepKind)}>
            {(Object.keys(STEP_LABELS) as StepKind[]).map((kind) => (
              <option key={kind} value={kind}>
                {STEP_LABELS[kind]}
              </option>
            ))}
          </SelectField>
        </div>
        <Button variant="secondary" disabled={steps.length >= 20} onClick={() => setSteps([...steps, newStep(adding)])}>
          <Plus className="size-4" aria-hidden />
          Add step
        </Button>
      </div>
    </div>
  );
}

function JsonEditor({ definition, onChange }: EditorProps) {
  const [text, setText] = useState(() => JSON.stringify(definition, null, 2));
  const [error, setError] = useState<string | null>(null);
  return (
    <TextAreaField
      label="Workflow definition (JSON)"
      hint="Valid changes are applied as you type."
      value={text}
      error={error}
      onChange={(e) => {
        setText(e.target.value);
        let json: unknown;
        try {
          json = JSON.parse(e.target.value);
        } catch {
          setError("This is not valid JSON yet.");
          return;
        }
        const parsed = workflowDefinitionSchema.safeParse(json);
        if (parsed.success) {
          setError(null);
          onChange({ ...parsed.data, name: definition.name, version: definition.version });
        } else setError(issuesOf(json).slice(0, 3).join(". "));
      }}
    />
  );
}

/** Form-based step builder with a JSON view of the same definition. */
export function DefinitionEditor(props: EditorProps) {
  const [tab, setTab] = useState("steps");
  return (
    <Tabs
      label="Editor view"
      value={tab}
      onChange={setTab}
      items={[
        { value: "steps", label: "Steps", content: <StepList {...props} /> },
        { value: "json", label: "JSON", content: <JsonEditor {...props} /> },
      ]}
    />
  );
}
