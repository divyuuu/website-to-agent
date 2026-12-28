import { chromium, type Page, type Request, type Response, type Route } from "playwright";
import { openSiteGateway, type Resolve } from "./site-gateway.js";
import { parseSite, type Site } from "./site-policy.js";

/** Browser-session rules shared by the workflow runner and page inspection. */

export function originOf(raw: string): string {
  return URL.canParse(raw) ? new URL(raw).origin : "invalid-url";
}

/** A failure with a message that is safe and useful to show to the user. */
export class SiteError extends Error {}

export class SignInFailed extends SiteError {}

export interface SignIn {
  /** Site-relative path of the page with the sign-in form. */
  path: string;
  username: string;
  password: string;
}

/** The public login of the bundled demo school site, used for local sites with no saved sign-in. */
export const DEMO_SIGN_IN: SignIn = { path: "/", username: "demo", password: "demo123" };

export interface SessionOptions {
  /** DNS lookup, injected in tests. */
  resolve?: Resolve;
  /** Answers requests from memory instead of the network (contract tests against saved pages). */
  respond?: (request: { url: string; method: string; postData: string | null }) => { status?: number; headers?: Record<string, string>; body?: string };
  /** Minimum time between page loads on a public website. Defaults to SITE_REQUEST_INTERVAL_MS or 1000. */
  intervalMs?: number;
}

export interface GuardedSession {
  page: Page;
  site: Site;
  /** Opens a path on the site; fails on error pages and on anything that leaves the site. */
  open(path: string): Promise<void>;
  signIn(details: SignIn): Promise<void>;
  /** Throws if the page left, or tried to leave, the site. */
  assertOnSite(): void;
  /** Turns a browser error into one that explains what happened, when the cause is known. */
  explain(err: unknown): unknown;
  close(): Promise<void>;
}

/** Removes a password from anything a page may have echoed back. Very short values would match ordinary text. */
export function withoutPassword<T>(value: T, password: string | undefined): T {
  if (!password || password.length < 4 || value === undefined) return value;
  const clean = (v: unknown): unknown => {
    if (typeof v === "string") return v.split(password).join("[redacted]");
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
    return v;
  };
  return clean(value) as T;
}

const nextLoad = new Map<string, number>();

/** Milliseconds to wait before the next page load on this origin, so loads stay `intervalMs` apart. */
export function reserveLoad(origin: string, intervalMs: number, now = Date.now()): number {
  const at = Math.max(now, nextLoad.get(origin) ?? 0);
  nextLoad.set(origin, at + intervalMs);
  return at - now;
}

function intervalFromEnv(): number {
  const raw = Number(process.env.SITE_REQUEST_INTERVAL_MS?.trim() || "1000");
  return Number.isFinite(raw) && raw >= 0 ? raw : 1000;
}

function isTopNavigation(request: Request): boolean {
  if (!request.isNavigationRequest()) return false;
  try {
    return request.frame().parentFrame() === null;
  } catch {
    // A popup's first request has no frame yet; it is a top-level navigation.
    return true;
  }
}

const PAGE_LOADS = new Set(["document", "xhr", "fetch"]);
const NOT_NEEDED = new Set(["image", "media", "font"]);
const REUSABLE = new Set(["stylesheet", "script"]);

/**
 * Opens a browser that can only talk to one website.
 *
 * The gateway enforces it at the network level for everything the browser does. The route
 * handler refuses other origins early, and records which address a page tried to go to.
 */
export async function openGuardedSession(baseUrl: string, options: SessionOptions = {}): Promise<GuardedSession> {
  const site = parseSite(baseUrl);
  const isPublic = site.kind === "public";
  const intervalMs = options.intervalMs ?? intervalFromEnv();
  const gateway = await openSiteGateway(site, options.resolve);
  const browser = await chromium
    .launch({
      headless: true,
      proxy: { server: gateway.url },
      args: [
        // WebRTC would send UDP around the proxy, and the browser never needs its own DNS.
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
      ],
    })
    .catch(async (err: unknown) => {
      await gateway.close();
      throw err;
    });

  let blocked: string | null = null;
  const assets = new Map<string, Promise<Parameters<Route["fulfill"]>[0] | null>>();

  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(isPublic ? 20_000 : 8000);
  context.on("page", (popup) => void popup.close().catch(() => undefined));
  // Also fires for redirect hops, which are never offered to the route handler.
  context.on("request", (request) => {
    const origin = originOf(request.url());
    if (origin !== site.origin && isTopNavigation(request)) blocked ??= origin;
  });
  if (isPublic) {
    context.on("response", (response: Response) => {
      const request = response.request();
      if (!REUSABLE.has(request.resourceType()) || request.method() !== "GET" || response.status() !== 200) return;
      if (assets.has(request.url())) return;
      const kept = response.body().then((body) => ({ status: 200, contentType: response.headers()["content-type"], body }), () => null);
      assets.set(request.url(), kept);
    });
  }
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (originOf(request.url()) !== site.origin) return route.abort("blockedbyclient");
    if (isPublic) {
      if (NOT_NEEDED.has(request.resourceType())) return route.abort("blockedbyclient");
      const kept = request.method() === "GET" ? await assets.get(request.url()) : null;
      if (kept) return route.fulfill(kept);
      if (PAGE_LOADS.has(request.resourceType())) {
        const wait = reserveLoad(site.origin, intervalMs);
        if (wait > 0) await new Promise((done) => setTimeout(done, wait));
      }
    }
    if (options.respond) {
      const answer = options.respond({ url: request.url(), method: request.method(), postData: request.postData() });
      return route.fulfill({ status: answer.status ?? 200, headers: { "content-type": "text/html; charset=utf-8", ...answer.headers }, body: answer.body ?? "" });
    }
    return route.continue();
  });

  const session: GuardedSession = {
    page,
    site,
    assertOnSite() {
      if (blocked) throw new SiteError(`blocked off-origin navigation to ${blocked}`);
      const current = page.url();
      if (current !== "about:blank" && originOf(current) !== site.origin) {
        throw new SiteError(`blocked off-origin navigation to ${originOf(current)}`);
      }
    },
    explain(err) {
      if (err instanceof SiteError) return err;
      if (blocked) return new SiteError(`blocked off-origin navigation to ${blocked}`);
      const refusal = gateway.refusal();
      if (refusal) return new SiteError(refusal);
      const message = err instanceof Error ? err.message : String(err);
      return /net::ERR_/.test(message)
        ? new SiteError("could not reach the website; is it running?")
        : err;
    },
    async open(path) {
      const target = new URL(path, site.origin);
      if (target.origin !== site.origin) throw new SiteError(`blocked off-origin navigation to ${target.origin}`);
      const response = await page.goto(target.toString(), { waitUntil: "domcontentloaded" });
      session.assertOnSite();
      if (response && response.status() >= 400) throw new SiteError(`the page answered with status ${response.status()}`);
    },
    async signIn(details) {
      try {
        await session.open(details.path);
        await submitSignIn(page);
      } catch (err) {
        const known = session.explain(err);
        // Browser errors quote what was typed, so they are never passed on from here.
        throw known instanceof SiteError ? known : new SignInFailed("the sign-in form could not be used");
      }

      async function submitSignIn(current: Page): Promise<void> {
        const password = current.locator('input[type="password"]:visible').first();
        if ((await password.count()) === 0) throw new SignInFailed(`no sign-in form was found at ${details.path}`);
        const form = current.locator("form").filter({ has: current.locator('input[type="password"]') }).first();
        await form.locator('input:is([type="text"], [type="email"], [type="tel"], :not([type])):visible').first().fill(details.username);
        await password.fill(details.password);
        const button = form.locator('button[type="submit"]:visible, input[type="submit"]:visible, button:not([type]):visible').first();
        const answered = current
          .waitForEvent("framenavigated", { predicate: (frame) => frame === current.mainFrame(), timeout: 8000 })
          .catch(() => undefined);
        if ((await button.count()) > 0) await button.click();
        else await password.press("Enter");
        // Signed in means: the form is gone, and the page that replaced it does not ask again.
        const refused = new SignInFailed("the website did not accept the sign-in details");
        await Promise.race([answered, password.waitFor({ state: "hidden" }).catch(() => undefined)]);
        await current.waitForLoadState("domcontentloaded");
        // A page that signs in with a script may still be swapping the form out.
        await password.waitFor({ state: "hidden", timeout: 1500 }).catch(() => {
          throw refused;
        });
        session.assertOnSite();
        if (await password.isVisible()) throw refused;
      }
    },
    async close() {
      await browser.close();
      await gateway.close();
    },
  };
  return session;
}
