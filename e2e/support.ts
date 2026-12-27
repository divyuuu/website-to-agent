import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export const FIXTURE_URL = `http://127.0.0.1:${process.env.E2E_FIXTURE_PORT ?? "4310"}`;

export interface ConsoleLog {
  errors: string[];
  /** Browser-logged failed fetches (4xx/5xx), expected only in error-path tests. */
  failedRequests: string[];
}

/** Each test gets its own tenant (dev header bootstrap) and a console-error collector. */
export const test = base.extend<{ tenant: string; consoleLog: ConsoleLog }>({
  tenant: async ({ page }, use, testInfo) => {
    const tenant = `e2e_${testInfo.project.name}_${Math.random().toString(16).slice(2, 10)}`;
    await page.addInitScript((t) => {
      if (!sessionStorage.getItem("w2a.e2e.init")) {
        localStorage.setItem("w2a.tenant", t);
        localStorage.removeItem("w2a.key");
        sessionStorage.setItem("w2a.e2e.init", "1");
      }
    }, tenant);
    await use(tenant);
  },
  consoleLog: async ({ page }, use) => {
    const log: ConsoleLog = { errors: [], failedRequests: [] };
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      if (/Failed to load resource: the server responded with a status of 4\d\d/.test(msg.text())) {
        log.failedRequests.push(msg.text());
      } else {
        log.errors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => log.errors.push(`pageerror: ${err.message}`));
    await use(log);
  },
});

export { expect };

export async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  // Full-page captures draw the sticky header wherever the page was scrolled to; start at the top.
  await page.evaluate("window.scrollTo(0, 0)");
  await page.screenshot({ path: `test-results/ui/${testInfo.project.name}-${name}.png`, fullPage: true });
}

/** axe-core scan: no serious or critical WCAG 2.1 A/AA violations. */
export async function expectAccessible(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}x, e.g. ${v.nodes[0]?.target.join(" ")})`);
  expect(bad, `axe violations on ${label}`).toEqual([]);
}

/**
 * Layout check (AUDIT B9): nothing visible sticks out of the viewport horizontally,
 * and nothing is cut off by an ancestor that clips its overflow. Scrollable strips
 * that are meant to scroll (the step rail on mobile) are skipped.
 */
export async function expectNoClipping(page: Page, label: string): Promise<void> {
  const offenders = await page.evaluate(() => {
    const out: string[] = [];
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) {
      out.push(`page scrolls horizontally: ${document.documentElement.scrollWidth} > ${vw}`);
    }
    const selector = "main h1, main h2, main p, main label, main button, main input, main select, main textarea, main td, main th, main .badge, main dd, main pre, header button, header .pill";
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.closest("[hidden], details:not([open]) > :not(summary)")) continue;
      if (el.closest(".stepper")) continue;
      const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
      if (rect.left < -1 || rect.right > vw + 1) {
        out.push(`${name} outside viewport (${Math.round(rect.left)}..${Math.round(rect.right)} of ${vw})`);
        continue;
      }
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.overflowX === "visible") continue;
        if (style.overflowX === "auto" || style.overflowX === "scroll") break;
        const box = a.getBoundingClientRect();
        if (rect.left < box.left - 1 || rect.right > box.right + 1) {
          out.push(`${name} clipped by ${a.tagName.toLowerCase()}.${a.className}`);
          break;
        }
      }
    }
    return out;
  });
  expect(offenders, `clipping on ${label}`).toEqual([]);
}

/** Create, propose and approve a workflow through the API (dev header bootstrap). */
export async function seedApprovedWorkflow(page: Page, tenant: string, stableName = "search_students"): Promise<string> {
  const h = { "x-tenant-id": tenant };
  const conn = await page.request.post("/connections", { headers: h, data: { baseUrl: FIXTURE_URL } });
  expect(conn.status()).toBe(201);
  const created = await page.request.post("/workflows", {
    headers: h,
    data: { stableName, connectionId: (await conn.json()).id },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).id as string;
  const definition = {
    name: stableName,
    version: 1,
    risk: "read_only",
    inputs: { student_id: { type: "string", required: true, maxLength: 40 } },
    preconditions: ["authenticated_session"],
    steps: [
      { navigate: "/students" },
      { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
      { click: { locator: { role: "button", name: "Search" } } },
      { assert: { locator: { role: "heading", name: "Student Results" } } },
      { extract: { fields: ["student_id", "name", "results"], columns: { student_id: "ID", name: "Name", results: "Results" } } },
    ],
    output: { type: "object", fields: ["student_id", "name", "results"] },
  };
  expect((await page.request.post(`/workflows/${id}/propose`, { headers: h, data: { definition } })).status()).toBe(200);
  expect((await page.request.post(`/workflows/${id}/approve`, { headers: h, data: {} })).status()).toBe(200);
  return id;
}
