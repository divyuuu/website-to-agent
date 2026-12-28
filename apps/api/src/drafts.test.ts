import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftFailed, type DraftProvider } from "@website-to-agent/ai-drafting";
import { openDatabase } from "@website-to-agent/database";
import { buildServer } from "./index.js";
import { keyHeaders } from "./test-support.js";

// Phase 10: AI drafts are suggestions. They cost a counted request and never skip review.

const PAGE = {
  path: "/students",
  title: "Students",
  controls: [{ role: "textbox" as const, name: "Student ID" }, { role: "button" as const, name: "Search" }],
  tables: [{ headers: ["ID", "Name"], rowCount: 4 }],
  links: [],
  lists: [],
  asksForSignIn: false,
};
const ANSWER = {
  problem: null,
  toolName: "find_student",
  steps: [
    { do: "open", path: "/students" },
    { do: "fill", field: "Student ID", input: "student_id" },
    { do: "click", role: "button", name: "Search" },
    { do: "read_table", columns: [{ field: "name", header: "Name" }] },
  ],
};

let dir: string;
let dbPath: string;
let server: ReturnType<typeof buildServer>;
let owner: Record<string, string>;
let operator: Record<string, string>;
let other: Record<string, string>;
let answers: (() => unknown)[];
let logged: string[];

const provider: DraftProvider = {
  name: "mock",
  model: "claude-opus-5-6",
  ask: async () => ({ output: await (answers.shift() ?? (() => ANSWER))(), model: "claude-opus-5-6", inputTokens: 1000, outputTokens: 100 }),
};
const start = (draftProvider: DraftProvider | null = provider) =>
  buildServer(dbPath, { webDist: join(dir, "missing"), draftProvider, inspections: { inspector: async () => PAGE } });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-draft-"));
  dbPath = join(dir, "t.db");
  owner = keyHeaders(dbPath, "t1", "owner");
  operator = keyHeaders(dbPath, "t1", "operator");
  other = keyHeaders(dbPath, "t2", "owner");
  answers = [];
  logged = [];
  vi.stubEnv("EXEC_RATE_LIMIT_PER_MIN", "100");
  vi.spyOn(console, "log").mockImplementation((...args) => void logged.push(args.join(" ")));
  server = start();
});
afterEach(async () => {
  await server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const post = (url: string, payload: object = {}, headers = operator) => server.inject({ method: "POST", url, headers, payload });
const get = async (url: string, headers = owner) => (await server.inject({ method: "GET", url, headers })).json();

async function inspect(): Promise<{ connectionId: string; inspectionId: string }> {
  const connectionId = (await post("/connections", { baseUrl: "http://localhost:4100" })).json().id as string;
  const inspectionId = (await post("/inspections", { connectionId, path: "/students", signIn: true })).json().id as string;
  await vi.waitFor(async () => expect((await get(`/inspections/${inspectionId}`)).inspection.status).toBe("succeeded"));
  return { connectionId, inspectionId };
}
const ask = (inspectionId: string, headers = operator, task = "Look up a student by ID") => post(`/inspections/${inspectionId}/draft`, { task }, headers);
function rows(sql: string): Record<string, unknown>[] {
  const db = openDatabase(dbPath);
  try {
    return db.prepare(sql).all() as Record<string, unknown>[];
  } finally {
    db.close();
  }
}

describe("AI drafting", () => {
  it("returns a draft, records its cost, and proposes nothing", async () => {
    const { connectionId, inspectionId } = await inspect();
    const res = await ask(inspectionId, operator, "Look up a student, password=hunter2");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, model: "claude-opus-5-6", definition: { name: "find_student", preconditions: ["authenticated_session"] } });
    expect(rows("SELECT status, model, prompt_version, attempts, input_tokens, output_tokens, cost_usd, task FROM ai_drafts")).toEqual([
      { status: "succeeded", model: "claude-opus-5-6", prompt_version: "draft-v1", attempts: 1, input_tokens: 1000, output_tokens: 100, cost_usd: 0.006, task: "Look up a student, [redacted]" },
    ]);
    expect(rows("SELECT id FROM workflow_versions")).toEqual([]);
    expect(rows("SELECT action, target FROM audit_events WHERE action = 'workflow.draft_ai'")).toEqual([{ action: "workflow.draft_ai", target: connectionId }]);
    expect(logged.join()).not.toContain("Look up a student");
  });

  it("marks the version for the reviewer, and it still needs an owner", async () => {
    const { connectionId, inspectionId } = await inspect();
    const { id: aiDraftId, definition } = (await ask(inspectionId)).json();
    const id = (await post("/workflows", { stableName: "find_student", connectionId })).json().id as string;
    expect((await post(`/workflows/${id}/propose`, { definition, aiDraftId: "made-up" })).statusCode).toBe(400);
    expect((await post(`/workflows/${id}/propose`, { definition, aiDraftId })).json()).toMatchObject({ ok: true, status: "proposed" });
    expect((await post(`/workflows/${id}/approve`)).statusCode).toBe(403);
    expect((await post("/executions", { workflowId: id, inputs: { student_id: "1" } })).statusCode).toBe(409);
    expect((await get(`/workflows/${id}`)).versions[0].aiAssisted).toBe(true);
    expect((await get(`/workflows/${id}/versions/1`)).version.aiAssisted).toBe(true);

    expect((await post(`/workflows/${id}/approve`, {}, owner)).statusCode).toBe(200);
    await post(`/workflows/${id}/propose`, { definition: { ...definition, version: 2 } });
    expect((await get(`/workflows/${id}`)).versions[1].aiAssisted).toBe(false);
  });

  it("does not accept another tenant's inspection or draft", async () => {
    const { inspectionId } = await inspect();
    const { id: aiDraftId, definition } = (await ask(inspectionId)).json();
    expect((await ask(inspectionId, other)).statusCode).toBe(404);
    const connectionId = (await post("/connections", { baseUrl: "http://localhost:4100" }, other)).json().id;
    const id = (await post("/workflows", { stableName: "find_student", connectionId }, other)).json().id;
    expect((await post(`/workflows/${id}/propose`, { definition, aiDraftId }, other)).statusCode).toBe(400);
  });

  it("needs an operator, a task, and a finished inspection of an active website", async () => {
    const { connectionId, inspectionId } = await inspect();
    expect((await ask(inspectionId, keyHeaders(dbPath, "t1", "viewer"))).statusCode).toBe(403);
    expect((await ask(inspectionId, operator, " x ")).statusCode).toBe(400);
    expect((await ask(inspectionId, operator, "x".repeat(501))).statusCode).toBe(400);
    expect((await ask("missing")).statusCode).toBe(404);
    await post(`/connections/${connectionId}/disable`, {}, owner);
    expect((await ask(inspectionId)).json()).toMatchObject({ error: "connection_disabled" });
    await post(`/connections/${connectionId}/enable`, {}, owner);
    const db = openDatabase(dbPath);
    db.exec("UPDATE inspections SET status = 'failed', result_json = NULL");
    db.close();
    expect((await ask(inspectionId)).statusCode).toBe(409);
    expect(rows("SELECT id FROM ai_drafts")).toEqual([]);
  });

  it("says why there is no draft: no usable answer, or the provider is unavailable", async () => {
    const { inspectionId } = await inspect();
    answers = [() => ({ ...ANSWER, steps: [], problem: "There are no grades." })];
    const none = await ask(inspectionId);
    expect([none.statusCode, none.json().error]).toEqual([422, "the AI found no way to do this on the page: There are no grades."]);
    answers = [
      () => {
        throw new DraftFailed("unavailable", "the AI provider did not accept MODEL_API_KEY", "bad api_key=sk-ant-1");
      },
    ];
    const down = await ask(inspectionId);
    expect([down.statusCode, down.json().error]).toEqual([503, "the AI provider did not accept MODEL_API_KEY"]);
    answers = [
      () => {
        throw new Error("a bug with details");
      },
    ];
    const bug = await ask(inspectionId);
    expect([bug.statusCode, bug.json().error]).toEqual([500, "internal error"]);
    expect(rows("SELECT status, attempts FROM ai_drafts ORDER BY rowid")).toEqual([{ status: "failed", attempts: 1 }, { status: "failed", attempts: 1 }, { status: "failed", attempts: 0 }]);
    expect(logged.join()).not.toContain("sk-ant-1");
  });

  it("stops at the daily limit, which failed requests count towards and other tenants do not share", async () => {
    await server.close();
    vi.stubEnv("AI_DRAFTS_PER_DAY", "2");
    server = start();
    const { inspectionId } = await inspect();
    answers = [() => 42, () => 42];
    expect([(await ask(inspectionId)).statusCode, (await ask(inspectionId)).statusCode]).toEqual([422, 200]);
    const res = await ask(inspectionId);
    expect([res.statusCode, res.json().error]).toEqual([429, "ai_quota_reached"]);
    const db = openDatabase(dbPath);
    db.exec("UPDATE ai_drafts SET tenant_id = 't2'");
    db.close();
    expect((await ask(inspectionId)).statusCode).toBe(200);
  });

  it("limits parallel requests", async () => {
    const { inspectionId } = await inspect();
    let release: (answer: unknown) => void = () => undefined;
    const waiting = new Promise<unknown>((resolve) => (release = resolve));
    answers = [() => waiting, () => waiting];
    const first = [ask(inspectionId), ask(inspectionId)];
    await vi.waitFor(() => expect(answers).toHaveLength(0));
    const third = await ask(inspectionId);
    expect([third.statusCode, third.json().error]).toEqual([429, "rate_limited"]);
    release(ANSWER);
    expect((await Promise.all(first)).map((r) => r.statusCode)).toEqual([200, 200]);
    expect((await ask(inspectionId)).statusCode).toBe(200);
  });

  it("is off without a provider, and /me says so", async () => {
    expect((await get("/me")).aiDrafting).toBe(true);
    await server.close();
    server = start(null);
    expect((await get("/me")).aiDrafting).toBe(false);
    const res = await ask("anything");
    expect([res.statusCode, res.json().error]).toEqual([503, "ai_disabled"]);
  });
});
