import { chromium } from "playwright";
import { redactDeep } from "@website-to-agent/secrets";
import {
  allowedBase,
  installOriginGuard,
  OffOriginBlocked,
  signInToDemoSite,
} from "@website-to-agent/workflow-engine/session.js";
import { pathSchema } from "@website-to-agent/workflow-engine/schema.js";
import { siteInspectionSchema, type SiteInspection } from "./schema.js";

export * from "./schema.js";

export interface InspectSiteOptions {
  baseUrl: string;
  /** Site-relative path, e.g. `/students`. */
  path: string;
  /** Sign in first (demo site only until Phase 9). */
  signIn?: boolean;
  timeoutMs?: number;
}

/**
 * Lists the visible controls, tables and same-site links of the current page, using the
 * accessible names that workflow locators match on. Source string, not a function: see
 * READ_TABLE_SCRIPT in packages/workflow-engine.
 */
const INVENTORY_SCRIPT = `(() => {
  const clean = (s) => String(s ?? "").replace(/\\s+/g, " ").trim().slice(0, 120);
  const visible = (el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  };
  const nameOf = (el) => {
    const ids = (el.getAttribute("aria-labelledby") || "").split(/\\s+/).filter(Boolean);
    const labelled = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
    const labels = el.labels ? Array.from(el.labels).map((l) => l.textContent).join(" ") : "";
    const own = el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA"
      ? (["submit", "button", "reset"].includes(el.type) ? el.value : "")
      : el.innerText;
    return clean(labelled) || clean(el.getAttribute("aria-label")) || clean(labels) || clean(own)
      || clean(el.getAttribute("placeholder")) || clean(el.getAttribute("title"));
  };
  const roleOf = (el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === "textarea") return "textbox";
    if (tag === "select") return el.multiple || el.size > 1 ? null : "combobox";
    if (tag === "button") return "button";
    if (tag === "a") return "link";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (["submit", "button", "reset"].includes(el.type)) return "button";
    return ["text", "email", "tel", "url"].includes(el.type) ? "textbox" : null;
  };
  const controls = [];
  const seen = new Set();
  let asksForSignIn = false;
  for (const el of document.querySelectorAll("input, textarea, select, button, a[href], h1, h2, h3, h4, h5, h6")) {
    if (!visible(el)) continue;
    if (el.type === "password") { asksForSignIn = true; continue; }
    const role = roleOf(el);
    const name = nameOf(el);
    const key = role + "|" + name;
    if (!role || !name || seen.has(key) || controls.length >= 200) continue;
    seen.add(key);
    controls.push({ role, name });
  }
  const tables = Array.from(document.querySelectorAll("table")).slice(0, 10).map((t) => ({
    headers: Array.from(t.querySelectorAll("th")).slice(0, 30).map((h) => clean(h.innerText)),
    rowCount: t.querySelectorAll("tbody tr").length,
  }));
  const links = [];
  const paths = new Set();
  for (const a of document.querySelectorAll("a[href]")) {
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || paths.has(url.pathname) || url.pathname.length > 200 || links.length >= 100) continue;
    paths.add(url.pathname);
    links.push({ text: nameOf(a), path: url.pathname });
  }
  return { path: location.pathname.slice(0, 500), title: document.title.slice(0, 200), controls, tables, links, asksForSignIn };
})()`;

/** Opens one page of a connected site in a guarded browser and returns what is on it. */
export async function inspectSite(options: InspectSiteOptions): Promise<SiteInspection> {
  const base = allowedBase(options.baseUrl);
  const path = pathSchema.parse(options.path);
  const browser = await chromium.launch({ headless: true });
  // One budget for the whole visit: closing the browser rejects whatever is still pending.
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void browser.close();
  }, options.timeoutMs ?? 20_000);
  try {
    const context = await browser.newContext();
    const guard = await installOriginGuard(context, base);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    try {
      if (options.signIn) await signInToDemoSite(page, base);
      const response = await page.goto(new URL(path, base).toString(), { waitUntil: "domcontentloaded" });
      guard.assertOnOrigin(page);
      if (response && response.status() >= 400) throw new Error(`the page answered with status ${response.status()}`);
    } catch (err) {
      const blocked = guard.blockedNavigation();
      if (blocked) throw new OffOriginBlocked(blocked);
      throw err;
    }
    return siteInspectionSchema.parse(redactDeep(await page.evaluate(INVENTORY_SCRIPT)));
  } catch (err) {
    if (timedOut) throw new Error("the page took too long to load");
    if (err instanceof Error && /ERR_FAILED|ERR_CONNECTION/.test(err.message)) {
      throw new Error("could not reach the website; is it running?");
    }
    throw err;
  } finally {
    clearTimeout(timer);
    await browser.close();
  }
}
