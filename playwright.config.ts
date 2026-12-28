import { defineConfig } from "@playwright/test";

const apiPort = Number(process.env.E2E_API_PORT ?? "3310");
const fixturePort = Number(process.env.E2E_FIXTURE_PORT ?? "4310");
const quotesPort = Number(process.env.E2E_QUOTES_PORT ?? "4311");
const mcpPort = Number(process.env.E2E_MCP_PORT ?? "3311");

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${apiPort}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    command: "node --import tsx e2e/server.ts",
    url: `http://127.0.0.1:${apiPort}/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { E2E_API_PORT: String(apiPort), E2E_FIXTURE_PORT: String(fixturePort), E2E_QUOTES_PORT: String(quotesPort), E2E_MCP_PORT: String(mcpPort) },
  },
});
