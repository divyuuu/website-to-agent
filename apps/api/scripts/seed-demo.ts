/** pnpm seed:demo [--tenant <id>] — a tenant with the demo school site and one approved tool. Safe to repeat. */
import { demoSiteUrlFromEnv, loadConfig, loadDotEnv } from "@website-to-agent/config";
import { parseOwnerKeyArgs } from "@website-to-agent/auth/owner-key.js";
import { seedDemo } from "../src/seed-demo.js";

loadDotEnv();

try {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  const { tenantId } = parseOwnerKeyArgs(args.length ? args : ["--tenant", "demo"]);
  const siteUrl = demoSiteUrlFromEnv();
  if (!siteUrl) throw new Error("there is no demo site here; set DEMO_SITE_URL and add it to INTERNAL_SITE_ORIGINS");
  const { databasePath, appBaseUrl, mcpPublicUrl } = loadConfig();
  const keys = await seedDemo(databasePath, { tenantId, siteUrl });
  if (!keys) {
    console.log(`The demo tool is already set up for tenant "${tenantId}". Nothing was changed.`);
    console.log(`Lost the keys? Create a new owner key: pnpm keys:create-owner --tenant ${tenantId}`);
  } else {
    console.log(`Demo tenant "${tenantId}" is ready, with the approved tool search_students.

Copy these keys now. They are stored only as hashes and are not shown again:

  owner    ${keys.owner}   manage everything
  agent    ${keys.agent}   call the tool
  visitor  ${keys.visitor}   look, but change and run nothing

Dashboard: ${new URL("/app/", appBaseUrl)}
Connect Claude Code:

  claude mcp add --transport http website-to-agent ${mcpPublicUrl} --header "x-mcp-key: ${keys.agent}"

Then ask: "Use the search_students tool to look up STU-002."`);
  }
} catch (err) {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
