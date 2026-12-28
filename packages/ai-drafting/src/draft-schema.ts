import { z } from "zod/v4";
import { pathInputs, workflowDefinitionSchema, type WorkflowDefinition, type WorkflowStep } from "@website-to-agent/workflow-engine/schema.js";
import type { SiteInspection } from "@website-to-agent/inspection/schema.js";

/**
 * What the model may answer. It mirrors the workflow schema with lists in place of records,
 * because structured outputs cannot describe objects with free keys. The model only fills in
 * this form; `toDefinition` builds the workflow and `workflowDefinitionSchema` has the last word.
 */
const input = z.string().describe("Name of the input the agent provides");
export const aiDraftSchema = z.object({
  problem: z.string().nullable().describe("Why the task cannot be done with this page, or null"),
  toolName: z.string(),
  steps: z.array(
    z.union([
      z.object({ do: z.literal("open"), path: z.string() }),
      z.object({ do: z.literal("fill"), field: z.string(), input }),
      z.object({ do: z.literal("choose"), field: z.string(), input }),
      z.object({ do: z.literal("click"), role: z.enum(["button", "link"]), name: z.string() }),
      z.object({ do: z.literal("check"), role: z.enum(["heading", "button", "link", "textbox", "combobox"]), name: z.string() }),
      z.object({ do: z.literal("read_table"), columns: z.array(z.object({ field: z.string(), header: z.string() })) }),
      z.object({ do: z.literal("read_list"), item: z.string(), fields: z.array(z.object({ field: z.string(), selector: z.string() })) }),
    ])
  ),
});
export type AiDraft = z.infer<typeof aiDraftSchema>;

/** The JSON schema sent to the provider, generated from the schema above. */
export function aiDraftJsonSchema(): Record<string, unknown> {
  const schema: Record<string, unknown> = { ...z.toJSONSchema(aiDraftSchema) };
  delete schema.$schema;
  return schema;
}

function toStep(step: AiDraft["steps"][number]): WorkflowStep {
  switch (step.do) {
    case "open":
      return { navigate: step.path };
    case "fill":
      return { fill: { locator: { role: "textbox", name: step.field }, valueFrom: `inputs.${step.input}` } };
    case "choose":
      return { select: { locator: { role: "combobox", name: step.field }, valueFrom: `inputs.${step.input}` } };
    case "click":
      return { click: { locator: { role: step.role, name: step.name } } };
    case "check":
      return { assert: { locator: { role: step.role, name: step.name } } };
    case "read_table":
      return { extract: { fields: step.columns.map((c) => c.field), columns: Object.fromEntries(step.columns.map((c) => [c.field, c.header])) } };
    case "read_list":
      return { extractList: { item: step.item, fields: Object.fromEntries(step.fields.map((f) => [f.field, f.selector])), limit: 50 } };
  }
}

/** Buttons and links that sound like they change something. A person may still add them by hand. */
const RISKY =
  /\b(add|apply|approve|book|buy|cancel|change|checkout|confirm|create|delete|donate|download|edit|install|log ?(in|out|off)|order|pay|post|publish|purchase|register|remove|reserve|reset|save|send|share|sign ?(in|out|up)|subscribe|submit|transfer|unsubscribe|update|upload|vote)\b/i;

/** `/tag/{tag}/` matches `/tag/love/`: an input stands for one part of an address that exists on the page. */
function matchesKnownPath(path: string, known: string[]): boolean {
  const split = (p: string) => p.split(/([/?#&=])/);
  const parts = split(path);
  return known.some((candidate) => {
    const real = split(candidate);
    return (
      real.length === parts.length &&
      parts.every((part, i) => {
        if (part === real[i]) return true;
        const [, before, after] = /^([^{}]*)\{[a-z][a-z0-9_]*\}([^{}]*)$/.exec(part) ?? [];
        return before !== undefined && real[i].length > before.length + after.length && real[i].startsWith(before) && real[i].endsWith(after);
      })
    );
  });
}

/** Everything the draft names must exist in the inspection. Returns the problems in words. */
function ungrounded(draft: AiDraft, page: SiteInspection, path: string): string[] {
  const problems: string[] = [];
  const has = (role: string, name: string) => page.controls.some((c) => c.role === role && c.name === name);
  const need = (at: string, role: string, name: string) => {
    if (!has(role, name)) problems.push(`${at}: the page has no ${role} named ${JSON.stringify(name.slice(0, 80))}`);
  };
  const known = [path, page.path, ...page.links.map((l) => l.path)];
  const reads = draft.steps.filter((s) => s.do === "read_table" || s.do === "read_list").length;
  if (draft.steps[0]?.do !== "open") problems.push('the first step must be "open"');
  if (reads !== 1 || !draft.steps.at(-1)?.do.startsWith("read_")) problems.push('the last step, and only the last step, must be "read_table" or "read_list"');
  draft.steps.forEach((step, i) => {
    const at = `step ${i + 1}`;
    if (step.do === "open" && !matchesKnownPath(step.path, known)) problems.push(`${at}: ${JSON.stringify(step.path.slice(0, 120))} is not an address from the inventory`);
    if (step.do === "fill") need(at, "textbox", step.field);
    if (step.do === "choose") need(at, "combobox", step.field);
    if (step.do === "check") need(at, step.role, step.name);
    if (step.do === "click") {
      need(at, step.role, step.name);
      if (RISKY.test(step.name)) problems.push(`${at}: clicking ${JSON.stringify(step.name.slice(0, 80))} might change something on the website`);
    }
    if (step.do === "read_table") {
      const table = page.tables.find((t) => step.columns.every((c) => t.headers.includes(c.header)));
      if (!step.columns.length || !table) problems.push(`${at}: no table has all of these columns`);
      if (new Set(step.columns.map((c) => c.field)).size !== step.columns.length) problems.push(`${at}: field names must be different`);
    }
    if (step.do === "read_list") {
      const list = page.lists.find((l) => l.item === step.item);
      if (!list) problems.push(`${at}: the inventory has no list ${JSON.stringify(step.item.slice(0, 80))}`);
      else if (!step.fields.length || !step.fields.every((f) => list.fields.some((known) => known.selector === f.selector))) {
        problems.push(`${at}: use only the selectors listed for ${JSON.stringify(step.item)}`);
      }
      if (new Set(step.fields.map((f) => f.field)).size !== step.fields.length) problems.push(`${at}: field names must be different`);
    }
  });
  return problems;
}

export interface DraftContext {
  page: SiteInspection;
  /** The path that was inspected. */
  path: string;
  signedIn: boolean;
}

/** Builds and checks the workflow. The model decides neither risk, sign-in, version nor limits. */
export function toDefinition(draft: AiDraft, { page, path, signedIn }: DraftContext): { definition: WorkflowDefinition } | { problems: string[] } {
  const problems = ungrounded(draft, page, path);
  if (problems.length) return { problems };
  const steps = draft.steps.map(toStep);
  const names = draft.steps.flatMap((s) => (s.do === "open" ? pathInputs(s.path) : s.do === "fill" || s.do === "choose" ? [s.input] : []));
  const last = steps[steps.length - 1];
  const fields = "extract" in last ? last.extract.fields : "extractList" in last ? Object.keys(last.extractList.fields) : [];
  const parsed = workflowDefinitionSchema.safeParse({
    name: draft.toolName,
    version: 1,
    risk: "read_only",
    inputs: Object.fromEntries(names.map((name) => [name, { type: "string", required: true, maxLength: 40 }])),
    preconditions: signedIn ? ["authenticated_session"] : [],
    steps,
    output: { type: "object", fields },
  });
  if (parsed.success) return { definition: parsed.data };
  const issues = parsed.error.issues.flatMap((i) => (i.code === "invalid_union" ? i.unionErrors.flatMap((e) => e.issues).filter((n) => n.code !== "unrecognized_keys" && n.message !== "Required") : [i]));
  return { problems: [...new Set(issues.map((i) => `${i.path.join(".")}: ${i.message}`))].slice(0, 8) };
}
