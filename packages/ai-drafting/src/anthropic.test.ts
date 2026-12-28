import { describe, expect, it } from "vitest";
import { anthropicProvider } from "./anthropic.js";
import { DraftFailed } from "./provider.js";

// The real SDK with its network replaced: these answers have the shape the Messages API documents.

const KEY = "sk-ant-test-0123456789";
const REQUEST = { system: "S", user: "U", schema: { type: "object" } };
const message = (o: object = {}) => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-opus-5-6",
  content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text: '{"problem":null}' }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 900, cache_creation_input_tokens: 0, cache_read_input_tokens: 100, output_tokens: 50 },
  ...o,
});

function provider(respond: () => Response | Promise<Response>, model?: string) {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return respond();
  };
  return { calls, provider: anthropicProvider({ apiKey: KEY, model, fetch: fetch as typeof globalThis.fetch }) };
}
const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "retry-after-ms": "1" } });
const ask = (p: ReturnType<typeof provider>, signal = new AbortController().signal) => p.provider.ask(REQUEST, signal);
async function failure(run: Promise<unknown>): Promise<DraftFailed> {
  const err = await run.then(() => undefined, (e: unknown) => e);
  expect(err).toBeInstanceOf(DraftFailed);
  expect((err as DraftFailed).message).not.toContain(KEY);
  return err as DraftFailed;
}

describe("anthropic provider", () => {
  it("asks for JSON that follows the schema and adds up the tokens", async () => {
    const p = provider(() => json(200, message()));
    expect(await ask(p)).toEqual({ output: { problem: null }, model: "claude-opus-5-6", inputTokens: 1000, outputTokens: 50 });
    const { url, headers, body } = p.calls[0];
    expect(url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(`${headers.get("authorization")} ${headers.get("x-api-key")}`).toContain(KEY);
    expect(body).toMatchObject({
      model: "claude-opus-5-6",
      system: "S",
      messages: [{ role: "user", content: "U" }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: { type: "object" } } },
      fallbacks: "default",
    });
    expect(JSON.stringify(body)).not.toContain(KEY);
  });

  it.each([
    ["schema_enforcement_failed", '{"problem":null}'],
    ["max_tokens", '{"problem":nu'],
    ["end_turn", "not json"],
  ])("does not use the text when it stopped with %s and %s", async (stop_reason, text) => {
    const answer = await ask(provider(() => json(200, message({ stop_reason, content: [{ type: "text", text }] }))));
    expect(answer).toMatchObject({ output: undefined, outputTokens: 50 });
  });

  it("explains a declined task", async () => {
    const err = await failure(ask(provider(() => json(200, message({ stop_reason: "refusal", content: [], stop_details: { type: "refusal", category: null, explanation: null } })))));
    expect(err).toMatchObject({ kind: "no_draft", message: expect.stringMatching(/declined this task/) });
  });

  it.each([
    [400, /refused the request/],
    [401, /did not accept MODEL_API_KEY/],
    [402, /billing problem/],
    [403, /did not accept MODEL_API_KEY/],
    [404, /claude-old is not available/],
    [429, /limit is reached/],
    [500, /not available right now/],
    [529, /not available right now/],
  ])("explains status %i", async (status, text) => {
    const err = await failure(ask(provider(() => json(status, { type: "error", error: { type: "x", message: `internal detail ${KEY}` } }), "claude-old")));
    expect(err.kind).toBe("unavailable");
    expect(err.message).toMatch(text);
    expect(err.message).not.toContain("internal detail");
  });

  it("explains a broken connection and a timeout", async () => {
    expect((await failure(ask(provider(() => Promise.reject(new TypeError("fetch failed")))))).message).toMatch(/could not reach/);
    const aborted = AbortSignal.abort();
    expect((await failure(ask(provider(() => json(200, message())), aborted))).message).toMatch(/took too long/);
  });
});
