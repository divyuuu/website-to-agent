import { redactDeep } from "@website-to-agent/secrets";
import {
  DEMO_SIGN_IN,
  openGuardedSession,
  withoutPassword,
  type SessionOptions,
  type SignIn,
} from "@website-to-agent/workflow-engine/session.js";
import { pathSchema } from "@website-to-agent/workflow-engine/schema.js";
import { siteInspectionSchema, type SiteInspection } from "./schema.js";

export * from "./schema.js";

export interface InspectSiteOptions extends SessionOptions {
  baseUrl: string;
  /** Site-relative path, e.g. `/students`. */
  path: string;
  /** Sign in first: with these details, or with the demo login when `true` (local sites only). */
  signIn?: SignIn | boolean;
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

  // Repeated items such as cards or search hits: siblings with the same tag and class.
  // The suggested fields are the innermost named elements that most of the items have.
  const plain = (s) => /^[A-Za-z_][\\w-]*$/.test(s || "");
  const selectorOf = (el) => {
    const prop = el.getAttribute("itemprop");
    if (prop && /^[\\w-]+$/.test(prop)) return { name: prop, selector: '[itemprop="' + prop + '"]' };
    const cls = Array.from(el.classList).find(plain);
    return cls ? { name: cls, selector: "." + cls } : null;
  };
  const lists = [];
  for (const parent of document.querySelectorAll("main, section, div, ul, ol, article")) {
    if (parent.closest("table, nav, header, footer, select")) continue;
    const groups = new Map();
    for (const child of parent.children) {
      const cls = Array.from(child.classList).find(plain);
      if (cls && visible(child)) groups.set(child.tagName + "." + cls, [...(groups.get(child.tagName + "." + cls) ?? []), child]);
    }
    for (const [key, items] of groups) {
      if (items.length < 3) continue;
      const item = "." + key.split(".")[1];
      const fields = [];
      for (const el of items[0].querySelectorAll("[class], [itemprop]")) {
        const found = selectorOf(el);
        const own = clean(el.innerText);
        if (!found || !own || fields.some((f) => f.selector === found.selector)) continue;
        if (Array.from(el.querySelectorAll("[class], [itemprop]")).some((inner) => selectorOf(inner) && clean(inner.innerText))) continue;
        const share = items.filter((i) => i.querySelector(found.selector)).length / items.length;
        if (share >= 0.6) fields.push({ ...found, sample: own });
      }
      const size = items.reduce((n, i) => n + (i.innerText ?? "").length, 0);
      if (fields.length > 0) lists.push({ size, item, count: document.querySelectorAll(item).length, fields: fields.slice(0, 8) });
    }
  }
  lists.sort((a, b) => b.size - a.size);
  return {
    path: location.pathname.slice(0, 500), title: document.title.slice(0, 200), controls, tables, links, asksForSignIn,
    lists: lists.slice(0, 5).map(({ item, count, fields }) => ({ item, count, fields })),
  };
})()`;

/** Opens one page of a connected site in a guarded browser and returns what is on it. */
export async function inspectSite(options: InspectSiteOptions): Promise<SiteInspection> {
  const path = pathSchema.parse(options.path);
  const details = options.signIn === true ? DEMO_SIGN_IN : options.signIn || null;
  // One budget for the whole visit: closing the browser rejects whatever is still pending.
  let timedOut = false;
  const session = await openGuardedSession(options.baseUrl, options);
  const timer = setTimeout(() => {
    timedOut = true;
    void session.close();
  }, options.timeoutMs ?? 30_000);
  try {
    if (details) await session.signIn(details);
    await session.open(path);
    const found = await session.page.evaluate(INVENTORY_SCRIPT);
    session.assertOnSite();
    return siteInspectionSchema.parse(redactDeep(withoutPassword(found, details?.password)));
  } catch (err) {
    if (timedOut) throw new Error("the page took too long to load");
    throw session.explain(err);
  } finally {
    clearTimeout(timer);
    await session.close();
  }
}
