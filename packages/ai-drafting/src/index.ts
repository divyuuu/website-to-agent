import { readFileSync } from "node:fs";
import type { SiteInspection } from "@website-to-agent/inspection/schema.js";
import { redactDeep, redactText } from "@website-to-agent/secrets";
import type { WorkflowDefinition } from "@website-to-agent/workflow-engine/schema.js";
import { anthropicProvider } from "./anthropic.js";
import { aiDraftJsonSchema, aiDraftSchema, toDefinition } from "./draft-schema.js";
import { DraftFailed, type DraftProvider, type DraftUsage } from "./provider.js";

export { anthropicProvider, DEFAULT_MODEL } from "./anthropic.js";
export { DraftFailed, type DraftProvider, type DraftUsage, type ProviderAnswer, type ProviderRequest } from "./provider.js";

/** Drafts a workflow from an inspected page and one sentence. A person still reviews and approves it. */

export const PROMPT_VERSION = "draft-v1";
const SYSTEM = readFileSync(new URL(`../prompts/${PROMPT_VERSION}.md`, import.meta.url), "utf8");
const SCHEMA = aiDraftJsonSchema();
const MAX_CONTROLS = 150;
const MAX_LINKS = 60;
/** One answer, and one more chance if it cannot be used. */
const MAX_ATTEMPTS = 2;

/** The provider from the environment, or null when AI drafting is not set up. */
export function providerFromEnv(env: NodeJS.ProcessEnv = process.env): DraftProvider | null {
  const provider = env.MODEL_PROVIDER?.trim() || "anthropic";
  if (provider !== "anthropic") throw new Error('MODEL_PROVIDER must be "anthropic"');
  const model = env.MODEL_NAME?.trim() || undefined;
  if (model && !/^claude-[a-z0-9-]{1,60}$/.test(model)) throw new Error("MODEL_NAME must be a Claude model ID, for example claude-opus-5-6");
  const apiKey = env.MODEL_API_KEY?.trim();
  return apiKey ? anthropicProvider({ apiKey, model }) : null;
}

/**
 * The part of the inspection that is sent to the provider: names and selectors only.
 * Sample values are left out, because they can be personal data from behind a sign-in.
 */
export function inventoryOf(page: SiteInspection, path: string): string {
  const inventory = {
    address: path,
    title: page.title,
    controls: page.controls.slice(0, MAX_CONTROLS),
    controlsNotShown: Math.max(0, page.controls.length - MAX_CONTROLS),
    tables: page.tables.map((t) => ({ columns: t.headers.filter(Boolean) })),
    lists: page.lists.map((l) => ({ item: l.item, count: l.count, fields: l.fields.map((f) => ({ name: f.name, selector: f.selector })) })),
    otherAddresses: page.links.slice(0, MAX_LINKS).map((l) => l.path),
    otherAddressesNotShown: Math.max(0, page.links.length - MAX_LINKS),
  };
  return asData(inventory);
}

/** JSON in which page text cannot close the tag it is placed in. */
function asData(value: unknown): string {
  return JSON.stringify(redactDeep(value)).replace(/</g, "\\u003c");
}

export interface DraftOptions {
  provider: DraftProvider;
  page: SiteInspection;
  path: string;
  signedIn: boolean;
  task: string;
  signal?: AbortSignal;
}

export interface DraftResult {
  definition: WorkflowDefinition;
  usage: DraftUsage;
}

export async function draftWorkflow({ provider, page, path, signedIn, task, signal = AbortSignal.timeout(150_000) }: DraftOptions): Promise<DraftResult> {
  const usage: DraftUsage = { model: provider.model, attempts: 0, inputTokens: 0, outputTokens: 0 };
  const base = `<task>\n${asData(task)}\n</task>\n\n<page_inventory>\n${inventoryOf(page, path)}\n</page_inventory>`;
  let user = base;
  try {
    while (usage.attempts < MAX_ATTEMPTS) {
      usage.attempts++;
      const answer = await provider.ask({ system: SYSTEM, user, schema: SCHEMA }, signal);
      usage.model = answer.model;
      usage.inputTokens += answer.inputTokens;
      usage.outputTokens += answer.outputTokens;
      if (answer.output === undefined) continue;
      const parsed = aiDraftSchema.safeParse(answer.output);
      if (parsed.success && parsed.data.problem) {
        throw new DraftFailed("no_draft", `the AI found no way to do this on the page: ${redactText(parsed.data.problem).slice(0, 300)}`);
      }
      const built = parsed.success
        ? toDefinition(parsed.data, { page, path, signedIn })
        : { problems: parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".")}: ${i.message}`) };
      if ("definition" in built) return { definition: built.definition, usage };
      user = `${base}\n\n<previous_answer>\n${asData(answer.output).slice(0, 8000)}\n</previous_answer>\n\nThe previous answer cannot be used:\n${built.problems.map((p) => `- ${p}`).join("\n")}\n\nAnswer again and fix these problems.`;
    }
    throw new DraftFailed("no_draft", "the AI did not produce a usable workflow; describe the task differently or write the steps by hand");
  } catch (err) {
    if (err instanceof DraftFailed) err.usage = usage;
    throw err;
  }
}

/** US dollars per million tokens (input, output), from the provider's price list of 2026-12-10. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-6": [4, 20],
  "claude-sonnet-5-6": [2, 10],
};

/** An estimate, or null when the price of the model is not known here. */
export function estimateCostUsd({ model, inputTokens, outputTokens }: DraftUsage): number | null {
  const price = PRICES[model];
  return price ? (inputTokens * price[0] + outputTokens * price[1]) / 1_000_000 : null;
}
