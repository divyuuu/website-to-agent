import type { BrowserContext, Page } from "playwright";

/** Browser-session rules shared by the workflow runner and page inspection. */

export function allowedBase(raw: string): URL {
  const u = new URL(raw);
  if (u.protocol !== "http:") throw new Error("Only http localhost allowed");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) {
    throw new Error(`Blocked origin: ${u.hostname}`);
  }
  return u;
}

export function originOf(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return "invalid-url";
  }
}

export class OffOriginBlocked extends Error {
  constructor(origin: string) {
    super(`blocked off-origin navigation to ${origin}`);
  }
}

export interface OriginGuard {
  /** Origin of the first blocked top-level navigation, or null. */
  blockedNavigation(): string | null;
  /** Throws OffOriginBlocked if the page left, or tried to leave, the base origin. */
  assertOnOrigin(page: Page): void;
}

/**
 * Origin guard (P7-7): every request, including each redirect hop and link
 * target, must stay on the connection origin. route.continue() would follow
 * redirects inside the browser without asking us again, so on-origin requests
 * are fetched here with redirects off and every Location is checked first.
 * Off-origin subresources are dropped; an off-origin top-level navigation is recorded.
 */
export async function installOriginGuard(context: BrowserContext, base: URL): Promise<OriginGuard> {
  let blocked: string | null = null;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const isTopNavigation = request.isNavigationRequest() && request.frame().parentFrame() === null;
    const block = (origin: string) => {
      if (isTopNavigation) blocked ??= origin;
      return route.abort("blockedbyclient");
    };
    const origin = originOf(request.url());
    if (origin !== base.origin) return block(origin);
    let response;
    try {
      response = await route.fetch({ maxRedirects: 0 });
    } catch {
      // Connection refused, reset, or the page closed: surface it as a network failure.
      return route.abort("failed");
    }
    const location = response.status() >= 300 && response.status() < 400 ? response.headers()["location"] : undefined;
    if (location) {
      const next = originOf(new URL(location, request.url()).toString());
      if (next !== base.origin) return block(next);
    }
    return route.fulfill({ response });
  });
  return {
    blockedNavigation: () => blocked,
    assertOnOrigin(page) {
      if (blocked) throw new OffOriginBlocked(blocked);
      if (page.url() !== "about:blank" && originOf(page.url()) !== base.origin) {
        throw new OffOriginBlocked(originOf(page.url()));
      }
    },
  };
}

/** Signs in to the demo site. Phase 9 replaces this with per-connection encrypted credentials. */
export async function signInToDemoSite(page: Page, base: URL): Promise<void> {
  await page.goto(new URL("/", base).toString(), { waitUntil: "domcontentloaded" });
  await page.getByLabel("Username").fill("demo");
  await page.getByLabel("Password").fill("demo123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/students*", { timeout: 8000 });
}
