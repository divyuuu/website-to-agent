import type { z } from "zod";
import {
  pathInputs,
  workflowDefinitionSchema,
  type WorkflowDefinition,
  type WorkflowStep,
} from "@website-to-agent/workflow-engine/schema.js";
import type { Connection, SiteInspection } from "./schemas.js";

export { workflowDefinitionSchema, type WorkflowDefinition, type WorkflowStep };

export type StepKind = "navigate" | "fill" | "select" | "click" | "waitFor" | "assert" | "extract" | "extractList";

export const STEP_LABELS: Record<StepKind, string> = {
  navigate: "Open a page",
  fill: "Fill in a field",
  select: "Choose from a list",
  click: "Click",
  waitFor: "Wait for something",
  assert: "Check something is shown",
  extract: "Read the results table",
  extractList: "Read a list of items",
};

export function kindOf(step: WorkflowStep): StepKind {
  return Object.keys(step)[0] as StepKind;
}

/** Turns page text into a valid field or tool name: "Student ID" → "student_id". */
export function toName(text: string, fallback = "value"): string {
  const name = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+|_+$/g, "")
    .slice(0, 60);
  return name || fallback;
}

/** A starting name for the first tool on a website: "https://quotes.example.com" → "read_quotes". */
export function suggestedName(website: Pick<Connection, "baseUrl">, demoSite: string | null): string {
  if (website.baseUrl === demoSite) return "search_students";
  const host = new URL(website.baseUrl).hostname.replace(/^www\./, "");
  return `read_${toName(host.split(".")[0], "website")}`;
}

/** Same rules while typing: keeps a trailing underscore, so "student_id" can be typed. */
export function toNameWhileTyping(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^[^a-z]+/, "").slice(0, 60);
}

/** One valid, distinct name per text, in order. */
function distinctNames(texts: string[], fallback: string): string[] {
  const names: string[] = [];
  for (const text of texts) {
    const base = toName(text, fallback);
    let name = base;
    for (let n = 2; names.includes(name); n++) name = `${base}_${n}`;
    names.push(name);
  }
  return names;
}

/** Reads a list the inspection found, with the parts it suggested. */
export function listStep(list: SiteInspection["lists"][number]): WorkflowStep {
  const names = distinctNames(list.fields.map((f) => f.name), "field");
  return { extractList: { item: list.item, fields: Object.fromEntries(names.map((name, i) => [name, list.fields[i].selector])), limit: 50 } };
}

export function newStep(kind: StepKind): WorkflowStep {
  switch (kind) {
    case "navigate":
      return { navigate: "/" };
    case "fill":
      return { fill: { locator: { role: "textbox", name: "" }, valueFrom: "inputs.query" } };
    case "select":
      return { select: { locator: { role: "combobox", name: "" }, valueFrom: "inputs.option" } };
    case "click":
      return { click: { locator: { role: "button", name: "" } } };
    case "waitFor":
      return { waitFor: { locator: { role: "heading", name: "" }, timeoutMs: 5000 } };
    case "assert":
      return { assert: { locator: { role: "heading", name: "" } } };
    case "extract":
      return { extract: { fields: ["value"], columns: { value: "" } } };
    case "extractList":
      return { extractList: { item: "", fields: { value: "" }, limit: 50 } };
  }
}

/** Keeps `inputs` and `output` in step with what the steps use. */
export function syncDefinition(def: WorkflowDefinition): WorkflowDefinition {
  const inputs: WorkflowDefinition["inputs"] = {};
  let fields: string[] = [];
  for (const step of def.steps) {
    const ref = "fill" in step ? step.fill.valueFrom : "select" in step ? step.select.valueFrom : null;
    if (ref && ref !== "inputs.") {
      const name = ref.replace("inputs.", "");
      inputs[name] = def.inputs[name] ?? { type: "string", required: true, maxLength: 40 };
    }
    if ("navigate" in step) {
      // A page address cannot have a gap, so its inputs are always required.
      for (const name of pathInputs(step.navigate)) inputs[name] = { ...(def.inputs[name] ?? { type: "string", maxLength: 40 }), required: true };
    }
    if ("extract" in step) fields = step.extract.fields;
    if ("extractList" in step) fields = Object.keys(step.extractList.fields);
  }
  return { ...def, inputs, output: { type: "object", fields: fields.length ? fields : def.output.fields } };
}

export function emptyDefinition(name: string, version = 1): WorkflowDefinition {
  return {
    name,
    version,
    risk: "read_only",
    inputs: {},
    preconditions: [],
    steps: [{ navigate: "/" }],
    output: { type: "object", fields: ["value"] },
  };
}

/** A first draft from what the inspection found: open, fill, search, check, read the table or list. */
export function draftFromInspection(name: string, page: SiteInspection, path: string, signIn: boolean): WorkflowDefinition {
  const pick = (role: string) => page.controls.filter((c) => c.role === role);
  const field = pick("textbox")[0];
  const button = pick("button").find((b) => /search|find|look|show|filter|go\b/i.test(b.name));
  const heading = pick("heading")[0];
  const headers = (page.tables[0]?.headers ?? []).filter(Boolean).slice(0, 20);
  const steps: WorkflowStep[] = [{ navigate: path }];
  if (field) steps.push({ fill: { locator: field, valueFrom: `inputs.${toName(field.name)}` } });
  if (field && button) steps.push({ click: { locator: button } });
  if (heading) steps.push({ assert: { locator: heading } });
  if (headers.length) {
    const fields = distinctNames(headers, "column");
    steps.push({ extract: { fields, columns: Object.fromEntries(fields.map((f, i) => [f, headers[i]])) } });
  } else {
    const list = page.lists.find((l) => l.fields.length > 0);
    if (list) steps.push(listStep(list));
  }
  return syncDefinition({ ...emptyDefinition(name), preconditions: signIn ? ["authenticated_session"] : [], steps });
}

/** One plain-language sentence per step, for the person who reviews it. */
export function describeStep(step: WorkflowStep): string {
  if ("navigate" in step) return `Open ${step.navigate}`;
  if ("fill" in step) return `Fill in “${step.fill.locator.name}” with ${step.fill.valueFrom.replace("inputs.", "")}`;
  if ("select" in step) return `Choose ${step.select.valueFrom.replace("inputs.", "")} in “${step.select.locator.name}”`;
  if ("click" in step) return `Click “${step.click.locator.name}”`;
  if ("waitFor" in step) {
    return step.waitFor.locator ? `Wait for “${step.waitFor.locator.name}”` : `Wait ${step.waitFor.timeoutMs} ms`;
  }
  if ("assert" in step) return `Check that “${step.assert.locator.name}” is shown`;
  if ("extractList" in step) {
    const { item, fields, limit } = step.extractList;
    return `Read ${Object.keys(fields).join(", ")} from every “${item}” on the page (at most ${limit})`;
  }
  return `Read ${step.extract.fields.join(", ")} from the results table`;
}

function listIssue(path: (string | number)[], message: string): string {
  if (path.includes("item")) return "say which items to read, for example .quote";
  if (path.includes("limit")) return "read between 1 and 200 items";
  return path.length > 2 ? "give every field a name and a CSS selector" : message;
}

/** Problems in words, e.g. "Step 2: fill in the element name". */
export function issuesOf(def: unknown): string[] {
  const parsed = workflowDefinitionSchema.safeParse(def);
  if (parsed.success) return [];
  const flat = (issues: z.ZodIssue[]): z.ZodIssue[] =>
    issues.flatMap((i) => {
      if (i.code !== "invalid_union") return [i];
      // The union variant that got furthest into the step is the one the user meant.
      const best = [...i.unionErrors].sort((a, b) => depth(b) - depth(a))[0];
      return best ? flat(best.issues) : [i];
    });
  const depth = (e: z.ZodError) => Math.max(...e.issues.map((i) => (i.code === "unrecognized_keys" ? 0 : i.path.length)));
  // An unnamed input is already reported on its step.
  const all = flat(parsed.error.issues).filter((i) => !i.message.endsWith("unknown input: "));
  // Output fields are derived from the steps, so their problems are reported there.
  const issues = all.some((i) => i.path[0] === "steps") ? all.filter((i) => i.path[0] !== "output") : all;
  const texts = issues.map((i) => {
    const [head, index, ...rest] = i.path;
    if (head === "steps" && typeof index === "number") {
      const what = rest.includes("extractList") ? listIssue(rest, i.message) : rest.includes("locator") ? "choose or type the element name" : rest.includes("columns") ? "fill in every column header" : rest.includes("valueFrom") ? "give the input a name" : i.message;
      return `Step ${index + 1}: ${what}`;
    }
    if (head === "name") return "Name: use lowercase letters, numbers and _, starting with a letter";
    return `${i.path.join(".") || "Workflow"}: ${i.message}`;
  });
  return [...new Set(texts)];
}

export interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
}

/** Line diff of two definitions (longest common subsequence; definitions are at most a few hundred lines). */
export function diffDefinitions(before: unknown, after: unknown): DiffLine[] {
  const a = JSON.stringify(before, null, 2).split("\n");
  const b = JSON.stringify(after, null, 2).split("\n");
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (i < a.length && (j >= b.length || lcs[i + 1][j] >= lcs[i][j + 1])) out.push({ kind: "removed", text: a[i++] });
    else out.push({ kind: "added", text: b[j++] });
  }
  return out;
}
