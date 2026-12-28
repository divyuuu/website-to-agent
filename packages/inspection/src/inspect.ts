import { parseSite, SiteNotAllowed } from "@website-to-agent/workflow-engine/site-policy.js";
import { inspectSite, type SiteInspection } from "./site.js";

/**
 * Inspects one address from the terminal, with the same browser guardrails as the dashboard.
 * Public websites need an owner's approval, which only the dashboard and the API can check.
 */
export async function inspectUrl(raw: string): Promise<SiteInspection> {
  const site = parseSite(raw);
  if (site.kind === "public") throw new SiteNotAllowed("Connect and approve public websites in the dashboard, then inspect them there");
  const { pathname, search } = new URL(raw);
  return inspectSite({ baseUrl: site.origin, path: pathname + search });
}
