import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runWorkflow } from "./runner.js";
import { workflowDefinitionSchema } from "./schema.js";

const definition = workflowDefinitionSchema.parse(
  JSON.parse(readFileSync(new URL("../../test-fixtures/quotes/search-quotes.json", import.meta.url), "utf8"))
);
const baseUrl = "https://quotes.toscrape.com";

describe("live: quotes.toscrape.com", () => {
  it("finds quotes by tag, over the real network and through the gateway", async () => {
    const result = await runWorkflow({ baseUrl, definition, inputs: { tag: "love" } });
    expect(result).toMatchObject({ status: "succeeded" });
    const rows = result.extracted?.rows as { text: string; author: string; tags: string }[];
    expect(rows).toHaveLength(10);
    for (const row of rows) expect(row.tags.split(", ")).toContain("love");
    expect(rows[0]).toMatchObject({ author: "André Gide", text: expect.stringContaining("hated for what you are") });
    console.log(`live: ${rows.length} quotes in ${result.durationMs} ms`);
  });

  it("signs in on the real form and returns nothing for an unknown tag", async () => {
    const result = await runWorkflow({
      baseUrl,
      definition: { ...definition, preconditions: ["authenticated_session"] },
      inputs: { tag: "no-such-tag-here" },
      signIn: { path: "/login", username: "practice", password: "practice-login" },
    });
    expect(result).toMatchObject({ status: "succeeded", extracted: { rows: [] } });
    console.log(`live: signed in and searched in ${result.durationMs} ms`);
  });
});
