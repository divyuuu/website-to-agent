import {
  test,
  expect,
  FIXTURE_URL,
  shot,
  expectAccessible,
  expectNoClipping,
  seedApprovedWorkflow,
} from "./support.js";
import type { Page, TestInfo } from "@playwright/test";

async function checkpoint(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await shot(page, testInfo, name);
  await expectAccessible(page, name);
  await expectNoClipping(page, name);
}

test.describe("/admin guided wizard", () => {
  test("connect, create, propose, approve and run a workflow", async ({ page, tenant, consoleLog }, testInfo) => {
    void tenant;
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Connect the website" })).toBeVisible();
    await expect(page.locator("#healthText")).toHaveText(/healthy/);
    await checkpoint(page, testInfo, "1-connect");

    await page.getByLabel("Website address").fill(FIXTURE_URL);
    await page.getByRole("button", { name: /Connect website/ }).click();
    await expect(page.getByRole("heading", { name: "Name the workflow" })).toBeVisible();
    await checkpoint(page, testInfo, "2-create");

    await page.getByRole("button", { name: /Create workflow/ }).click();
    await expect(page.getByRole("heading", { name: "Describe the task" })).toBeVisible();
    await checkpoint(page, testInfo, "3-propose");

    await page.getByRole("button", { name: /Propose workflow/ }).click();
    await expect(page.getByRole("heading", { name: "Review and approve" })).toBeVisible();
    await checkpoint(page, testInfo, "4-review");

    await page.getByLabel(/I understand this workflow can read/).check();
    await page.getByRole("button", { name: /Approve/ }).click();
    await expect(page.getByRole("heading", { name: "Run the workflow" })).toBeVisible();
    await checkpoint(page, testInfo, "5-run");

    await page.getByRole("button", { name: /Run workflow/ }).click();
    const result = page.locator("#runResult");
    await expect(result.locator(".badge")).toHaveText("succeeded");
    await expect(result.getByRole("columnheader", { name: "Student ID" })).toBeVisible();
    await expect(result.getByRole("cell", { name: "STU-001" })).toBeVisible();
    await expect(result.getByRole("cell", { name: "Aarav Sharma" })).toBeVisible();
    await checkpoint(page, testInfo, "5b-result");

    // B13: the workflow list refreshes after wizard actions, without a reload.
    await page.locator("#advancedTools > summary").click();
    const row = page.locator("#wfRows tr", { hasText: "search_students" });
    await expect(row).toContainText("approved");
    await expect(row).toContainText("v1");
    await checkpoint(page, testInfo, "6-advanced");

    expect(consoleLog.errors).toEqual([]);
    expect(consoleLog.failedRequests).toEqual([]);
  });

  test("continues an existing workflow instead of failing on its name", async ({ page, tenant, consoleLog }, testInfo) => {
    await seedApprovedWorkflow(page, tenant);
    await page.goto("/admin");
    await page.getByLabel("Website address").fill(FIXTURE_URL);
    await page.getByRole("button", { name: /Connect website/ }).click();
    await expect(page.getByRole("heading", { name: "Name the workflow" })).toBeVisible();

    // Creating the same name again explains how to continue it (B14).
    await page.getByRole("button", { name: /Create workflow/ }).click();
    await expect(page.locator("#step2Error")).toContainText("already exists");

    const picker = page.getByLabel("Continue an existing workflow");
    await expect(picker.locator("option", { hasText: "search_students" })).toHaveCount(1);
    await picker.selectOption({ label: "search_students · approved v1" });
    await checkpoint(page, testInfo, "2b-existing");
    await page.getByRole("button", { name: /Continue with this workflow/ }).click();
    await expect(page.getByRole("heading", { name: "Run the workflow" })).toBeVisible();
    await page.getByRole("button", { name: /Run workflow/ }).click();
    await expect(page.locator("#runResult .badge")).toHaveText("succeeded");

    expect(consoleLog.errors).toEqual([]);
  });

  test("proposes v2 of an approved workflow while v1 keeps running", async ({ page, tenant, consoleLog }, testInfo) => {
    await seedApprovedWorkflow(page, tenant);
    await page.goto("/admin");
    await page.getByLabel("Website address").fill(FIXTURE_URL);
    await page.getByRole("button", { name: /Connect website/ }).click();
    await page.getByLabel("Continue an existing workflow").selectOption({ label: "search_students · approved v1" });
    await page.getByRole("button", { name: /Continue with this workflow/ }).click();
    await page.getByRole("button", { name: /Propose a new version/ }).click();
    await expect(page.getByRole("heading", { name: "Describe the task" })).toBeVisible();
    await expect(page.locator("#step3Version")).toHaveText("2");
    await page.getByRole("button", { name: /Propose workflow/ }).click();
    await expect(page.getByRole("heading", { name: "Review and approve" })).toBeVisible();
    await expect(page.locator("#reviewMeta")).toContainText("Version 2");
    await checkpoint(page, testInfo, "4b-review-v2");
    await page.getByLabel(/I understand this workflow can read/).check();
    await page.getByRole("button", { name: /Approve/ }).click();
    await page.getByRole("button", { name: /Run workflow/ }).click();
    await expect(page.locator("#runResult .badge")).toHaveText("succeeded");
    await expect(page.locator("#runResult .result-meta")).toContainText("v2");
    expect(consoleLog.errors).toEqual([]);
  });

  test("shows clear errors for bad input", async ({ page, tenant, consoleLog }, testInfo) => {
    void tenant;
    await page.goto("/admin");
    await page.getByLabel("Website address").fill("https://example.com");
    await page.getByRole("button", { name: /Connect website/ }).click();
    await expect(page.locator("#step1Error")).toContainText("not allowed");
    await checkpoint(page, testInfo, "1b-error");

    await page.getByLabel("Website address").fill(FIXTURE_URL);
    await page.getByRole("button", { name: /Connect website/ }).click();
    await page.getByLabel("Workflow name").fill("Bad Name");
    await page.getByRole("button", { name: /Create workflow/ }).click();
    await expect(page.locator("#step2Error")).toContainText("lowercase");
    expect(consoleLog.errors).toEqual([]);
  });

  test("keeps working after the first owner key is created in header mode", async ({ page, tenant, consoleLog }) => {
    void tenant;
    await page.goto("/admin");
    await page.locator("#advancedTools > summary").click();
    await page.getByLabel("Key name").fill("laptop");
    await page.getByLabel("Role").selectOption("owner");
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.locator("#keyOut")).toContainText("w2a_");
    await expect(page.locator("#keyOut")).toContainText("saved");
    await expect(page.locator("#keyRows")).toContainText("laptop");
    await page.reload();
    await page.locator("#advancedTools > summary").click();
    await expect(page.locator("#wfRows")).toContainText("No workflows yet");
    await expect(page.locator("#authNotice")).toBeHidden();
    expect(consoleLog.errors).toEqual([]);
  });

  test("asks for an owner key when the tenant header is refused", async ({ page, tenant, consoleLog }, testInfo) => {
    const boot = await page.request.post("/mcp-keys", {
      headers: { "x-tenant-id": tenant },
      data: { name: "owner", role: "owner" },
    });
    expect(boot.status()).toBe(201);
    await page.goto("/admin");
    const notice = page.locator("#authNotice");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("owner key");
    await expect(notice).toContainText("pnpm keys:create-owner");
    await checkpoint(page, testInfo, "0-signin");

    await notice.getByRole("button", { name: /Open settings/ }).click();
    await page.getByLabel("API key").fill((await boot.json()).plaintext);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(notice).toBeHidden();
    expect(consoleLog.errors).toEqual([]);
  });
});
