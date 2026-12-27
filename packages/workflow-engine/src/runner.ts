import { chromium, type Page } from "playwright";
import type { WorkflowDefinition } from "./schema.js";
import { allowedBase, installOriginGuard, OffOriginBlocked, signInToDemoSite } from "./session.js";

export type ExecutionStatus =
  | "succeeded"
  | "failed"
  | "timed_out"
  | "blocked_for_auth";

export interface ExecutionResult {
  status: ExecutionStatus;
  extracted?: Record<string, unknown>;
  error?: string;
  durationMs: number;
}

export interface RunOptions {
  baseUrl: string;
  definition: WorkflowDefinition;
  inputs: Record<string, string>;
  timeoutMs?: number;
}

interface TableData {
  headers: string[];
  rows: string[][];
}

/**
 * Reads the first table on the page: header texts and every body row's cell texts.
 * Kept as a source string on purpose: a function passed to page.evaluate is
 * serialized, and tsx/esbuild may wrap nested functions with a `__name` helper
 * that does not exist in the browser (it broke runs under `pnpm dev`).
 */
export const READ_TABLE_SCRIPT = `(() => {
  const table = document.querySelector("table");
  if (!table) return { headers: [], rows: [] };
  let headerCells = Array.from(table.querySelectorAll("thead th"));
  if (!headerCells.length) {
    const first = table.querySelector("tr");
    headerCells = first ? Array.from(first.querySelectorAll("th")) : [];
  }
  const text = (el) => (el.innerText ?? el.textContent ?? "").trim();
  return {
    headers: headerCells.map(text),
    rows: Array.from(table.querySelectorAll("tbody tr")).map((tr) => Array.from(tr.querySelectorAll("td")).map(text)),
  };
})()`;

async function readTable(page: Page): Promise<TableData> {
  return (await page.evaluate(READ_TABLE_SCRIPT)) as TableData;
}

/** Maps extract fields to columns by header text; throws when a header is missing. */
export function mapColumns(
  table: TableData,
  fields: string[],
  columns: Record<string, string>
): Record<string, string>[] {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const headers = table.headers.map(norm);
  const index: Record<string, number> = {};
  for (const field of fields) {
    const wanted = columns[field];
    const i = headers.indexOf(norm(wanted));
    if (i < 0) throw new ColumnNotFound(wanted);
    index[field] = i;
  }
  return table.rows
    .filter((cells) => cells.length > 0)
    .map((cells) => Object.fromEntries(fields.map((f) => [f, cells[index[f]] ?? ""])));
}

class ColumnNotFound extends Error {
  constructor(header: string) {
    super(`extract column not found: ${header}`);
  }
}

function roleLocator(page: Page, role: string, name: string) {
  const supported = ["textbox", "button", "heading", "link", "combobox"];
  if (!supported.includes(role)) {
    throw new Error(`Unsupported locator role: ${role}`);
  }
  return page.getByRole(role as "button", { name });
}

function isTimeout(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /timeout|timed out|exceeded/i.test(msg);
}

export async function runWorkflow(opts: RunOptions): Promise<ExecutionResult> {
  const started = Date.now();
  const timeoutMs = opts.timeoutMs ?? 30000;
  let base: URL;
  try {
    base = allowedBase(opts.baseUrl);
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "bad baseUrl",
      durationMs: Date.now() - started,
    };
  }

  for (const [key, value] of Object.entries(opts.inputs)) {
    const def = opts.definition.inputs[key];
    if (!def) {
      return { status: "failed", error: `unknown input: ${key}`, durationMs: Date.now() - started };
    }
    if (value.length > def.maxLength) {
      return { status: "failed", error: `input too long: ${key}`, durationMs: Date.now() - started };
    }
  }
  for (const [key, def] of Object.entries(opts.definition.inputs)) {
    if (def.required && !(key in opts.inputs)) {
      return { status: "failed", error: `missing input: ${key}`, durationMs: Date.now() - started };
    }
  }

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const guard = await installOriginGuard(context, base);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const assertOnOrigin = () => guard.assertOnOrigin(page);

    const finish = (r: Omit<ExecutionResult, "durationMs">): ExecutionResult => ({
      ...r,
      durationMs: Date.now() - started,
    });

    if (Date.now() - started > timeoutMs) return finish({ status: "timed_out", error: "overall timeout" });

    try {
      if (opts.definition.preconditions.includes("authenticated_session")) {
        await signInToDemoSite(page, base);
        assertOnOrigin();
      }

      let extracted: Record<string, unknown> | undefined;

      for (const step of opts.definition.steps) {
        if (Date.now() - started > timeoutMs) return finish({ status: "timed_out", error: "overall timeout" });

        if ("navigate" in step) {
          const target = new URL(step.navigate, base).toString();
          allowedBase(target);
          await page.goto(target, { waitUntil: "domcontentloaded" });
        } else if ("fill" in step) {
          const key = step.fill.valueFrom.replace("inputs.", "");
          const value = opts.inputs[key] ?? "";
          await roleLocator(page, step.fill.locator.role, step.fill.locator.name).fill(value);
        } else if ("click" in step) {
          await roleLocator(page, step.click.locator.role, step.click.locator.name).click();
          await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => undefined);
        } else if ("select" in step) {
          const key = step.select.valueFrom.replace("inputs.", "");
          const value = opts.inputs[key] ?? "";
          await page.getByRole("combobox", { name: step.select.locator.name }).selectOption(value);
        } else if ("waitFor" in step) {
          const t = step.waitFor.timeoutMs ?? 5000;
          if (step.waitFor.locator) {
            await roleLocator(page, step.waitFor.locator.role, step.waitFor.locator.name).waitFor({ timeout: t });
          } else {
            await page.waitForTimeout(Math.min(t, 5000));
          }
        } else if ("assert" in step) {
          try {
            await roleLocator(page, step.assert.locator.role, step.assert.locator.name).first().waitFor({ timeout: 8000 });
          } catch {
            return finish({ status: "failed", error: `assertion failed: ${step.assert.locator.name}` });
          }
        } else if ("extract" in step) {
          const table = await readTable(page);
          const columns = step.extract.columns;
          extracted = columns
            ? { fields: step.extract.fields, rows: mapColumns(table, step.extract.fields, columns) }
            : { fields: step.extract.fields, rows: table.rows };
        }
        assertOnOrigin();
      }

      return finish({ status: "succeeded", extracted });
    } catch (err) {
      if (err instanceof OffOriginBlocked || err instanceof ColumnNotFound) {
        return finish({ status: "failed", error: err.message });
      }
      const blocked = guard.blockedNavigation();
      if (blocked) {
        return finish({ status: "failed", error: new OffOriginBlocked(blocked).message });
      }
      if (/login|sign in|unauthorized|401/i.test(err instanceof Error ? err.message : "")) {
        return finish({ status: "blocked_for_auth", error: "authentication required" });
      }
      if (isTimeout(err)) return finish({ status: "timed_out", error: "step timeout" });
      return finish({ status: "failed", error: err instanceof Error ? err.message : "execution failed" });
    }
  } finally {
    await browser.close();
  }
}
