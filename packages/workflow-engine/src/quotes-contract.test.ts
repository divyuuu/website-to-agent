import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runWorkflow } from "./runner.js";
import { workflowDefinitionSchema } from "./schema.js";
import { reserveLoad } from "./session.js";

// Contract with the one real public site, checked against pages saved on 2026-12-28
// (packages/test-fixtures/quotes, shortened to three quotes). `pnpm test:live` checks the live site.

const saved = (name: string) => readFileSync(new URL(`../../test-fixtures/quotes/${name}.html`, import.meta.url), "utf8");

export const searchQuotes = {
  name: "search_quotes_by_tag",
  version: 1,
  risk: "read_only",
  inputs: { tag: { type: "string", required: true, maxLength: 40 } },
  steps: [
    { navigate: "/tag/{tag}/" },
    { assert: { locator: { role: "heading", name: "Viewing tag" } } },
    { extractList: { item: ".quote", fields: { text: '[itemprop="text"]', author: '[itemprop="author"]', tags: ".tag" } } },
  ],
  output: { type: "object", fields: ["text", "author", "tags"] },
};

describe("quotes.toscrape.com contract", () => {
  it("reads quotes by tag from the saved page", async () => {
    const asked: string[] = [];
    const result = await runWorkflow({
      baseUrl: "https://quotes.toscrape.com",
      definition: workflowDefinitionSchema.parse(searchQuotes),
      inputs: { tag: "love" },
      intervalMs: 0,
      respond: ({ url }) => {
        asked.push(url);
        return url.endsWith(".css") ? { headers: { "content-type": "text/css" } } : { body: saved("tag-love") };
      },
    });
    expect(result.status).toBe("succeeded");
    expect(asked[0]).toBe("https://quotes.toscrape.com/tag/love/");
    const rows = result.extracted?.rows as Record<string, string>[];
    expect(rows).toHaveLength(3);
    expect(rows).toContainEqual({ text: "“If you can make a woman laugh, you can make her do anything.”", author: "Marilyn Monroe", tags: "girls, love" });
  }, 30_000);

  it("signs in through the real login form, whose password label points to the wrong field", async () => {
    const posts: (string | null)[] = [];
    const result = await runWorkflow({
      baseUrl: "https://quotes.toscrape.com",
      definition: workflowDefinitionSchema.parse({ ...searchQuotes, preconditions: ["authenticated_session"] }),
      inputs: { tag: "love" },
      signIn: { path: "/login", username: "reader", password: "any-password" },
      intervalMs: 0,
      respond: ({ url, method, postData }) => {
        if (method === "POST") posts.push(postData);
        return { body: url.endsWith("/login") && method === "GET" ? saved("login") : saved("tag-love") };
      },
    });
    expect(result.status).toBe("succeeded");
    expect(posts).toHaveLength(1);
    expect(Object.fromEntries(new URLSearchParams(posts[0] ?? ""))).toEqual({ csrf_token: "recorded-csrf-token", username: "reader", password: "any-password" });
  }, 30_000);

  it("keeps an input inside its place in the address", async () => {
    const asked: string[] = [];
    const go = (tag: string) =>
      runWorkflow({
        baseUrl: "https://quotes.toscrape.com",
        definition: workflowDefinitionSchema.parse(searchQuotes),
        inputs: { tag },
        intervalMs: 0,
        respond: ({ url }) => {
          asked.push(url);
          return { body: "<h1>Viewing tag</h1>" };
        },
      });
    expect((await go("../login?x=1#y")).status).toBe("succeeded");
    expect(asked).toEqual(["https://quotes.toscrape.com/tag/..%2Flogin%3Fx%3D1%23y/"]);
    for (const tag of ["..", ".", "", "  "]) expect(await go(tag), tag).toMatchObject({ status: "failed", error: "input tag cannot be used in the page address" });
    expect(asked).toHaveLength(1);
  }, 60_000);

  it("spaces page loads on one site and lets others pass", () => {
    const now = 1_000_000;
    expect(reserveLoad("https://a.example", 1000, now)).toBe(0);
    expect(reserveLoad("https://a.example", 1000, now + 200)).toBe(800);
    expect(reserveLoad("https://a.example", 1000, now + 300)).toBe(1700);
    expect(reserveLoad("https://b.example", 1000, now + 300)).toBe(0);
    expect(reserveLoad("https://a.example", 1000, now + 9000)).toBe(0);
  });
});
