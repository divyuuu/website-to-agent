import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { buildFixtureServer } from "@website-to-agent/fixture-site";
import { inspectUrl } from "./inspect.js";

describe("pnpm inspect", () => {
  it("refuses public and private-network addresses", async () => {
    await expect(inspectUrl("https://example.com/")).rejects.toThrow(/approve public websites in the dashboard/);
    await expect(inspectUrl("http://example.com/")).rejects.toThrow(/must use https/);
    await expect(inspectUrl("https://10.0.0.1/")).rejects.toThrow(/public domain name/);
  });

  it("inspects the fixture login page without its login details", async () => {
    const app = buildFixtureServer();
    await app.listen({ port: 0, host: "127.0.0.1" });
    try {
      const page = await inspectUrl(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/`);
      expect(page.title).toContain("Login");
      expect(page.asksForSignIn).toBe(true);
      expect(page.controls.some((c) => c.role === "button")).toBe(true);
      expect(JSON.stringify(page)).not.toContain("demo123");
    } finally {
      await app.close();
    }
  }, 60_000);

  it("does not follow a redirect to another site", async () => {
    let reached = false;
    const other = createServer((_req, res) => {
      reached = true;
      res.end("other");
    });
    await new Promise<void>((ready) => other.listen(0, "127.0.0.1", ready));
    const site = createServer((_req, res) => res.writeHead(302, { location: `http://127.0.0.1:${(other.address() as AddressInfo).port}/` }).end());
    await new Promise<void>((ready) => site.listen(0, "127.0.0.1", ready));
    try {
      await expect(inspectUrl(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`)).rejects.toThrow(/blocked off-origin navigation/);
      expect(reached).toBe(false);
    } finally {
      other.close();
      site.close();
    }
  }, 60_000);
});
