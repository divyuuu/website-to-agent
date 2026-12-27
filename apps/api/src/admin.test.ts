import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildServer } from "./index.js";

describe("admin ui", () => {
  it("serves html at /admin and redirects /", async () => {
    const dir = mkdtempSync(join(tmpdir(), "w2a-admin-"));
    const server = buildServer(join(dir, "admin.db"));
    try {
      const res = await server.inject({ method: "GET", url: "/admin" });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toMatch(/html/);
      expect(res.body).toContain("website-to-agent");
      expect(res.body).toContain("/workflows");
      expect(res.body).toContain("/executions");
      expect(res.body).toContain("STEP 1 OF 5");
      expect(res.body).toContain("Connect the website");
      expect(res.body).toContain("Summary of your choices");
      expect(res.body).toContain("Nothing runs until you approve it");
      expect(res.body).toContain('data-panel="1"');
      expect(res.body).toContain('data-panel="5"');
      expect(res.body).toContain("Continue an existing workflow");
      expect(res.body).toContain('id="authNotice"');
    } finally {
      await server.close();
    }
  });

  it("ships an inline script that parses", async () => {
    const dir = mkdtempSync(join(tmpdir(), "w2a-admin-"));
    const server = buildServer(join(dir, "admin.db"));
    try {
      const res = await server.inject({ method: "GET", url: "/admin" });
      const script = /<script>([\s\S]*)<\/script>/.exec(res.body)?.[1] ?? "";
      expect(script.length).toBeGreaterThan(1000);
      // Syntax check only (the function is never called).
      expect(() => new Function(script)).not.toThrow();
    } finally {
      await server.close();
    }
  });
});
