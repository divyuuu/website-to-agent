import type { Page, TestInfo } from "@playwright/test";
import { test, expect, FIXTURE_URL, QUOTES_URL, shot, expectAccessible, expectNoClipping, seedApprovedWorkflow } from "./support.js";

// The dashboard at /app, against the real API, MCP server, demo site and Chromium runner.

type Role = "owner" | "operator" | "viewer";

async function checkpoint(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await shot(page, testInfo, `app-${name}`);
  await expectAccessible(page, name);
  await expectNoClipping(page, name);
}

/** Creates the keys through the dev bootstrap; the owner key comes last because it ends the bootstrap. */
async function keysFor(page: Page, tenant: string): Promise<Record<Role, string>> {
  const keys = {} as Record<Role, string>;
  for (const role of ["viewer", "operator", "owner"] as Role[]) {
    const res = await page.request.post("/mcp-keys", { headers: { "x-tenant-id": tenant }, data: { name: `${role}-key`, role } });
    expect(res.status()).toBe(201);
    keys[role] = (await res.json()).plaintext;
  }
  return keys;
}

async function signIn(page: Page, key: string, path = "/app/"): Promise<void> {
  await page.goto(path);
  await page.getByLabel("API key").fill(key);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Sign in/ })).toBeHidden();
}

/** Uses the menu the way a person does: on a phone it has to be opened first. */
async function openPage(page: Page, name: string): Promise<void> {
  const menu = page.getByRole("button", { name: "Open menu" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test.describe("/app dashboard", () => {
  test("a new user goes from a website to a working agent connection", async ({ page, tenant, consoleLog }, testInfo) => {
    const { owner } = await keysFor(page, tenant);
    await page.goto("/app/");
    await expect(page.getByRole("heading", { name: "Sign in with your API key" })).toBeVisible();
    await checkpoint(page, testInfo, "0-signin");
    await signIn(page, owner);
    await expect(page.getByText("No workflows yet")).toBeVisible();
    await checkpoint(page, testInfo, "1-empty");

    await openPage(page, "New workflow");
    await page.getByLabel("Website address").fill(FIXTURE_URL);
    await checkpoint(page, testInfo, "2-website");
    await page.getByRole("button", { name: "Add website" }).click();

    // Without signing in the demo site only shows its login page; the dashboard says so.
    await page.getByLabel("Page path").fill("/students");
    await page.getByRole("button", { name: "Inspect page" }).click();
    await expect(page.getByText(/This page asks for a sign-in/)).toBeVisible();
    await page.getByLabel(/Sign in first/).check();
    await page.getByRole("button", { name: "Inspect again" }).click();
    const found = page.getByRole("region", { name: "What we found" });
    await expect(found).toContainText("Student ID");
    await expect(found).toContainText("ID, Name, Results");
    await checkpoint(page, testInfo, "3-inspected");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByRole("listitem", { name: "Step 3: Click" }).getByLabel("Element name")).toHaveValue("Search");
    await checkpoint(page, testInfo, "4-task");
    await page.getByRole("button", { name: "Send for review" }).click();
    await expect(page.getByText(/This workflow clicks “Search”/)).toBeVisible();
    await checkpoint(page, testInfo, "5-review");
    await page.getByLabel(/I checked every step/).check();
    await page.getByRole("button", { name: "Approve version 1" }).click();

    await page.getByLabel("Student id").fill("STU-001");
    await page.getByRole("button", { name: "Run workflow" }).click();
    const result = page.getByRole("region", { name: "Run result" });
    await expect(result.getByRole("cell", { name: "Aarav Sharma" })).toBeVisible();
    await checkpoint(page, testInfo, "6-run");

    await page.getByRole("link", { name: "Connect an agent" }).last().click();
    await page.getByRole("button", { name: "Create an agent key" }).click();
    await expect(page.getByLabel("Agent key")).toHaveValue(/^w2a_/);
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByText("Tools your agent can see: search_students")).toBeVisible();
    await checkpoint(page, testInfo, "7-connect");

    // The copied command really works: use its address and key the way an agent would.
    const command = await page.getByRole("region", { name: "Claude Code command" }).innerText();
    const [, url, key] = /website-to-agent (\S+) --header "x-mcp-key: (w2a_[0-9a-f]+)"/.exec(command) ?? [];
    const call = await page.request.post(url, {
      headers: { "x-mcp-key": key, accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_students", arguments: { student_id: "STU-002" } } },
    });
    expect(await call.text()).toContain("Diya Patel");

    await openPage(page, "Run history");
    const runs = page.getByRole("region", { name: "Runs" }).locator("tbody tr");
    await expect(runs).toHaveCount(2);
    await checkpoint(page, testInfo, "8-runs");
    await runs.first().getByRole("link").click();
    await expect(page.getByRole("cell", { name: "Diya Patel" })).toBeVisible();
    await checkpoint(page, testInfo, "9-run-detail");

    await openPage(page, "Audit log");
    const events = page.getByRole("region", { name: "Audit events" });
    await expect(events.getByText("Ran a workflow")).toHaveCount(2);
    await expect(events.getByText("Approved a version")).toBeVisible();
    await checkpoint(page, testInfo, "10-audit");
    await page.getByLabel("Action").selectOption("workflow.approve");
    await expect(events.locator("tbody tr")).toHaveCount(1);

    // The key lives in this tab only, and a reload keeps the session.
    expect(await page.evaluate("Object.values(localStorage).join().includes('w2a_')")).toBe(false);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
    expect(consoleLog.errors).toEqual([]);
    expect(consoleLog.failedRequests).toEqual([]);
  });

  test("version 2 is reviewed and compared while version 1 keeps running", async ({ page, tenant, consoleLog }, testInfo) => {
    const id = await seedApprovedWorkflow(page, tenant);
    const { operator, owner } = await keysFor(page, tenant);
    await signIn(page, operator, `/app/workflows/${id}`);
    await page.getByRole("link", { name: "Propose new version" }).click();
    await page.getByRole("button", { name: "Remove column 3" }).click();
    await checkpoint(page, testInfo, "11-propose");
    await page.getByRole("button", { name: "Send for review" }).click();
    await expect(page.getByText("Version 2 is waiting for review")).toBeVisible();
    await expect(page.getByText("Version 1 keeps running until this one is approved.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Approve/ })).toHaveCount(0);

    // Version 1 still answers with all three columns.
    await page.getByLabel("Student id").fill("STU-003");
    await page.getByRole("button", { name: "Run workflow" }).click();
    await expect(page.getByRole("region", { name: "Run result" })).toContainText("Science:91");

    await page.evaluate("sessionStorage.clear()");
    await signIn(page, owner, `/app/workflows/${id}`);
    await expect(page.getByRole("region", { name: "Changes" })).toContainText('-         "results": "Results"');
    await checkpoint(page, testInfo, "12-review-v2");
    await page.getByLabel(/I checked every step/).check();
    await page.getByRole("button", { name: "Approve version 2" }).click();
    await expect(page.getByRole("heading", { name: "Live: version 2" })).toBeVisible();
    await page.getByLabel("Student id").fill("STU-003");
    await page.getByRole("button", { name: "Run workflow" }).click();
    const result = page.getByRole("region", { name: "Run result" });
    await expect(result).toContainText("Kabir Singh");
    await expect(result).not.toContainText("Science:91");
    expect(consoleLog.errors).toEqual([]);
  });

  test("the kill switch removes the tool from agents at once", async ({ page, tenant, consoleLog }, testInfo) => {
    const id = await seedApprovedWorkflow(page, tenant);
    const { owner, operator } = await keysFor(page, tenant);
    await signIn(page, owner, `/app/workflows/${id}`);
    const tools = async () => (await (await page.request.post("/mcp-check", { headers: { "x-mcp-key": operator }, data: {} })).json()).tools;
    expect(await tools()).toEqual(["search_students"]);
    await page.getByRole("button", { name: "Disable workflow" }).click();
    const dialog = page.getByRole("dialog", { name: "Disable search_students?" });
    await expect(dialog).toBeVisible();
    await checkpoint(page, testInfo, "13-disable");
    await dialog.getByRole("button", { name: "Disable" }).click();
    await expect(page.getByText("This workflow is disabled.")).toBeVisible();
    expect(await tools()).toEqual([]);
    await page.getByRole("button", { name: "Enable workflow" }).click();
    await expect(page.getByText("This workflow is enabled.")).toBeVisible();
    expect(await tools()).toEqual(["search_students"]);
    expect(consoleLog.errors).toEqual([]);
  });

  test("keys are shown once and stop working when revoked", async ({ page, tenant, consoleLog }, testInfo) => {
    const { owner } = await keysFor(page, tenant);
    await signIn(page, owner);
    await openPage(page, "API keys");
    await page.getByLabel("Name", { exact: true }).fill("support-agent");
    await page.getByRole("button", { name: "Create key" }).click();
    const created = (await page.getByTestId("new-key").innerText()).trim();
    expect(created).toMatch(/^w2a_[0-9a-f]{32}$/);
    await checkpoint(page, testInfo, "14-new-key");
    await page.getByRole("button", { name: "I saved it" }).click();
    await expect(page.getByText(created)).toHaveCount(0);
    expect((await page.request.get("/me", { headers: { "x-mcp-key": created } })).status()).toBe(200);
    await checkpoint(page, testInfo, "15-keys");
    await page.getByRole("button", { name: "Revoke support-agent" }).click();
    await page.getByRole("button", { name: "Revoke key" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("region", { name: "API keys" })).toContainText("Revoked");
    expect((await page.request.get("/me", { headers: { "x-mcp-key": created } })).status()).toBe(401);
    expect(consoleLog.errors).toEqual([]);
  });

  test("a viewer can look but not change anything", async ({ page, tenant, consoleLog }, testInfo) => {
    const id = await seedApprovedWorkflow(page, tenant);
    const { viewer } = await keysFor(page, tenant);
    await signIn(page, viewer, `/app/workflows/${id}`);
    await expect(page.getByRole("heading", { name: "Live: version 1" })).toBeVisible();
    for (const name of [/Run workflow/, /Approve/, /Disable/]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    await checkpoint(page, testInfo, "16-viewer");
    await page.goto("/app/keys");
    await expect(page.getByText("Only owners can manage keys")).toBeVisible();
    await page.goto("/app/setup");
    await expect(page.getByText("Your key is read-only")).toBeVisible();
    expect(consoleLog.errors).toEqual([]);
    expect(consoleLog.failedRequests).toEqual([]);
  });

  test("a public website waits for an owner, and its password is never shown again", async ({ page, tenant, consoleLog }, testInfo) => {
    const { operator, owner } = await keysFor(page, tenant);
    await signIn(page, operator, "/app/setup");
    // Connecting only records the address. Nothing in this test opens the real website.
    await page.getByLabel("Website address").fill("https://quotes.toscrape.com/tag/love/");
    await page.getByRole("button", { name: "Add website" }).click();
    await expect(page.getByText("https://quotes.toscrape.com is waiting for approval.")).toBeVisible();
    await checkpoint(page, testInfo, "19-waiting-operator");
    const { connections } = await (await page.request.get("/connections", { headers: { "x-mcp-key": operator } })).json();
    const refused = await page.request.post("/inspections", { headers: { "x-mcp-key": operator }, data: { connectionId: connections[0].id, path: "/" } });
    expect(refused.status()).toBe(409);

    await page.evaluate("sessionStorage.clear()");
    await signIn(page, owner);
    await openPage(page, "Websites");
    const card = page.getByRole("region", { name: "https://quotes.toscrape.com" });
    await expect(card.getByRole("button", { name: "Approve website" })).toBeDisabled();
    await checkpoint(page, testInfo, "20-websites-pending");
    await card.getByLabel("I am allowed to automate this website.").check();
    await card.getByRole("button", { name: "Approve website" }).click();
    await expect(card.getByText("Active")).toBeVisible();

    await card.getByRole("button", { name: "Add sign-in details" }).click();
    await page.getByLabel("User name").fill("reader");
    await page.getByLabel("Password").fill("e2e-password-1");
    await checkpoint(page, testInfo, "21-sign-in-details");
    const answers: Promise<string>[] = [];
    page.on("response", (res) => {
      if (new URL(res.url()).pathname.startsWith("/connections")) answers.push(res.text());
    });
    await page.getByRole("button", { name: "Save sign-in details" }).click();
    await expect(card.getByText(/form at \/login/)).toBeVisible();
    await checkpoint(page, testInfo, "22-websites");
    expect(answers.length).toBeGreaterThan(1);
    expect((await Promise.all(answers)).join()).not.toContain("e2e-password-1");
    expect(await page.content()).not.toContain("e2e-password-1");

    await card.getByRole("button", { name: "Disable website" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Disable" }).click();
    await expect(card.getByText("Disabled")).toBeVisible();
    await openPage(page, "Audit log");
    const events = page.getByRole("region", { name: "Audit events" });
    for (const text of ["Connected a website", "Approved a website", "Saved sign-in details", "Disabled a website"]) await expect(events.getByText(text)).toBeVisible();
    expect(consoleLog.errors).toEqual([]);
    expect(consoleLog.failedRequests).toEqual([]);
  });

  test("a page with a list becomes a tool that takes part of the address as input", async ({ page, tenant, consoleLog }, testInfo) => {
    const { owner } = await keysFor(page, tenant);
    await signIn(page, owner, "/app/setup");
    await page.getByLabel("Website address").fill(QUOTES_URL);
    await page.getByRole("button", { name: "Add website" }).click();
    await page.getByLabel("Page path").fill("/tag/love/");
    await page.getByRole("button", { name: "Inspect page" }).click();
    await expect(page.getByRole("region", { name: "What we found" })).toContainText(".quote (3 items");
    await checkpoint(page, testInfo, "23-list-found");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Tool name").fill("search_quotes_by_tag");
    await page.getByLabel("Page path").fill("/tag/{tag}/");
    await checkpoint(page, testInfo, "24-list-steps");
    await page.getByRole("button", { name: "Send for review" }).click();
    await checkpoint(page, testInfo, "25-list-review");
    await page.getByLabel(/I checked every step/).check();
    await page.getByRole("button", { name: "Approve version 1" }).click();
    await page.getByLabel("Tag").fill("love");
    await page.getByRole("button", { name: "Run workflow" }).click();
    const result = page.getByRole("region", { name: "Run result" });
    await expect(result).toContainText("Marilyn Monroe");
    await expect(result.locator("tbody tr")).toHaveCount(3);
    await checkpoint(page, testInfo, "26-list-run");

    // A tag the site does not have is reported as a failed run, not as an empty answer.
    await page.getByLabel("Tag").fill("nothing");
    await page.getByRole("button", { name: "Run workflow" }).click();
    await expect(result).toContainText("the page answered with status 404");
    expect(consoleLog.errors).toEqual([]);
  });

  test("an AI draft is marked, can be undone, and runs only after approval", async ({ page, tenant, consoleLog }, testInfo) => {
    const { owner } = await keysFor(page, tenant);
    await signIn(page, owner, "/app/setup");
    await page.getByLabel("Website address").fill(FIXTURE_URL);
    await page.getByRole("button", { name: "Add website" }).click();
    await page.getByLabel("Page path").fill("/students");
    await page.getByLabel(/Sign in first/).check();
    await page.getByRole("button", { name: "Inspect page" }).click();
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByLabel(/Describe the task/).fill("Look up a student by ID and return the name and results");
    await page.getByRole("button", { name: "Draft with AI" }).click();
    await expect(page.getByText("The AI suggested 5 steps.")).toBeVisible();
    await expect(page.getByLabel("Tool name")).toHaveValue("get_student_results");
    await expect(page.getByText("AI suggestion")).toHaveCount(5);
    await expect(page.getByText("evil.example")).toHaveCount(0);
    await page.getByText("Show what changed").click();
    await expect(page.getByRole("region", { name: "Changes" })).toContainText('+   "name": "get_student_results"');
    await checkpoint(page, testInfo, "ai-1-draft");

    await page.getByRole("button", { name: "Go back to the previous steps" }).click();
    await expect(page.getByLabel("Tool name")).toHaveValue("search_students");
    await page.getByRole("button", { name: "Draft with AI" }).click();
    await expect(page.getByText("AI suggestion")).toHaveCount(5);

    await page.getByRole("button", { name: "Send for review" }).click();
    await expect(page.getByText(/Drafted with AI\. Check that every step/)).toBeVisible();
    await checkpoint(page, testInfo, "ai-2-review");
    await page.getByLabel(/I checked every step/).check();
    await page.getByRole("button", { name: "Approve version 1" }).click();
    await page.getByLabel("Student id").fill("STU-001");
    await page.getByRole("button", { name: "Run workflow" }).click();
    await expect(page.getByRole("region", { name: "Run result" }).getByRole("cell", { name: "Aarav Sharma" })).toBeVisible();

    await openPage(page, "Audit log");
    await expect(page.getByRole("region", { name: "Audit events" }).getByText("Drafted steps with AI")).toHaveCount(2);
    expect(consoleLog.errors).toEqual([]);
  });

  test("mistakes are explained", async ({ page, tenant, consoleLog }, testInfo) => {
    const { owner } = await keysFor(page, tenant);
    await page.goto("/app/");
    await page.getByLabel("API key").fill("w2a_00000000000000000000000000000000");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toContainText("not accepted");
    await checkpoint(page, testInfo, "17-bad-key");
    await signIn(page, owner, "/app/setup");
    await page.getByLabel("Website address").fill("http://example.com");
    await page.getByRole("button", { name: "Add website" }).click();
    await expect(page.getByRole("alert")).toContainText("Public websites must use https");
    await page.getByLabel("Website address").fill("http://127.0.0.1:9");
    await page.getByRole("button", { name: "Add website" }).click();
    await page.getByRole("button", { name: "Inspect page" }).click();
    await expect(page.getByRole("alert")).toContainText("could not reach the website");
    await checkpoint(page, testInfo, "18-unreachable");
    await page.goto("/app/nope");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    expect(consoleLog.errors).toEqual([]);
  });
});
