import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signInFor } from "@website-to-agent/connections";
import { openDatabase } from "@website-to-agent/database";
import type { InspectSiteOptions } from "@website-to-agent/inspection";
import { buildServer } from "./index.js";
import { keyHeaders } from "./test-support.js";

// Phase 9: public websites need an owner's approval, and saved sign-ins never come back out.

const PUBLIC = "https://quotes.toscrape.com";
const SIGN_IN = { path: "/login", username: "reader@example.com", password: "Correct-Horse-9" };

let dir: string;
let dbPath: string;
let server: ReturnType<typeof buildServer>;
let owner: Record<string, string>;
let operator: Record<string, string>;
let viewer: Record<string, string>;
let other: Record<string, string>;
let inspected: InspectSiteOptions[];
let logged: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-conn-"));
  dbPath = join(dir, "t.db");
  owner = keyHeaders(dbPath, "t1", "owner");
  operator = keyHeaders(dbPath, "t1", "operator");
  viewer = keyHeaders(dbPath, "t1", "viewer");
  other = keyHeaders(dbPath, "t2", "owner");
  vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 3).toString("base64"));
  logged = [];
  vi.spyOn(console, "log").mockImplementation((...args) => void logged.push(args.join(" ")));
  inspected = [];
  server = buildServer(dbPath, {
    webDist: join(dir, "missing"),
    inspections: {
      inspector: async (options) => {
        inspected.push(options);
        return { path: options.path, title: "", controls: [], tables: [], links: [], lists: [], asksForSignIn: false };
      },
    },
  });
});
afterEach(async () => {
  await server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const post = (url: string, payload: object = {}, headers = owner) => server.inject({ method: "POST", url, headers, payload });
const list = async (headers = owner) => (await server.inject({ method: "GET", url: "/connections", headers })).json().connections;
const audits = async () =>
  (await server.inject({ method: "GET", url: "/audit-events", headers: owner })).json().events.map((e: { action: string }) => e.action);
const add = async (baseUrl = PUBLIC, headers = operator) => (await post("/connections", { baseUrl }, headers)).json().id as string;

describe("approving websites", () => {
  it("keeps a public website closed until an owner approves it", async () => {
    const created = await post("/connections", { baseUrl: `${PUBLIC}/tag/love/` }, operator);
    expect(created.json()).toMatchObject({ baseUrl: PUBLIC, status: "pending" });
    const { id } = created.json();
    const waiting = await post("/inspections", { connectionId: id, path: "/" }, operator);
    expect([waiting.statusCode, waiting.json().error]).toEqual([409, "connection_pending"]);
    expect((await post(`/connections/${id}/approve`, {}, operator)).statusCode).toBe(403);
    expect((await post(`/connections/${id}/approve`, {}, other)).statusCode).toBe(404);
    expect((await post(`/connections/${id}/approve`)).json()).toEqual({ ok: true, status: "active" });
    expect((await post(`/connections/${id}/approve`)).statusCode).toBe(409);
    expect((await post("/inspections", { connectionId: id, path: "/" }, operator)).statusCode).toBe(202);
    expect((await list())[0]).toMatchObject({ kind: "public", status: "active", approvedAt: expect.any(String) });
    expect(await audits()).toEqual(expect.arrayContaining(["connection.create", "connection.approve"]));
  });

  it("does not let disable and enable replace the approval", async () => {
    const id = await add();
    await post(`/connections/${id}/disable`);
    expect((await post(`/connections/${id}/enable`)).json().status).toBe("pending");
    await post(`/connections/${id}/approve`);
    await post(`/connections/${id}/disable`);
    expect((await post(`/connections/${id}/enable`)).json().status).toBe("active");
  });

  it("opens local websites at once, as before", async () => {
    expect((await post("/connections", { baseUrl: "http://localhost:4100" }, operator)).json()).toMatchObject({ status: "active" });
    expect((await list())[0]).toMatchObject({ kind: "local", signInSavedAt: null });
  });

  it("refuses private and disguised addresses, and audits the attempt without the password in it", async () => {
    for (const baseUrl of ["https://169.254.169.254/latest", "http://10.0.0.5", "https://db.internal", "file:///etc/passwd", "data:text/html,hello", "https://bob:Hidden-Pw@example.com"]) {
      expect((await post("/connections", { baseUrl })).statusCode, baseUrl).toBe(400);
    }
    expect((await audits()).filter((a: string) => a === "connection.refuse")).toHaveLength(6);
    expect(await list()).toEqual([]);
    const events = (await server.inject({ method: "GET", url: "/audit-events", headers: owner })).body;
    expect(events).toContain("169.254.169.254");
    expect(events).not.toContain("Hidden-Pw");
  });
});

describe("saved sign-ins", () => {
  it("are owner-only, tenant-scoped and validated", async () => {
    const id = await add();
    expect((await post(`/connections/${id}/sign-in`, SIGN_IN, operator)).statusCode).toBe(403);
    expect((await post(`/connections/${id}/sign-in`, SIGN_IN, viewer)).statusCode).toBe(403);
    expect((await post(`/connections/${id}/sign-in`, SIGN_IN, other)).statusCode).toBe(404);
    for (const bad of [{ ...SIGN_IN, path: "https://evil.example" }, { ...SIGN_IN, password: "" }, { ...SIGN_IN, extra: 1 }, {}]) {
      const res = await post(`/connections/${id}/sign-in`, bad);
      expect(res.statusCode).toBe(400);
      expect(res.body).not.toContain(SIGN_IN.password);
    }
  });

  it("never appear in the database files, in answers or in logs, and still work", async () => {
    const id = await add();
    await post(`/connections/${id}/approve`);
    const answers = [await post(`/connections/${id}/sign-in`, SIGN_IN)];
    expect(answers[0].json()).toEqual({ ok: true, status: "active" });
    answers.push(await post("/inspections", { connectionId: id, path: "/", signIn: true }, operator));
    expect(inspected[0].signIn).toEqual(SIGN_IN);
    for (const url of ["/connections", "/audit-events", `/inspections/${answers[1].json().id}`, "/metrics"]) {
      answers.push(await server.inject({ method: "GET", url, headers: owner }));
    }
    const files = readdirSync(dir).filter((f) => f.startsWith("t.db"));
    const stored = files.map((f) => readFileSync(join(dir, f), "latin1")).join("");
    expect(files.length).toBeGreaterThan(0);
    expect(stored).toContain("/login");
    const everything = stored + answers.map((a) => a.body).join("") + logged.join("");
    for (const secret of [SIGN_IN.password, SIGN_IN.username]) expect(everything).not.toContain(secret);
    expect((await list(viewer))[0]).toMatchObject({ signInPath: "/login", signInSavedAt: expect.any(String) });
  });

  it("can be replaced and removed", async () => {
    const id = await add();
    const open = () => {
      const db = openDatabase(dbPath);
      try {
        return signInFor(db, "t1", id, PUBLIC);
      } finally {
        db.close();
      }
    };
    await post(`/connections/${id}/sign-in`, SIGN_IN);
    await post(`/connections/${id}/sign-in`, { ...SIGN_IN, password: "Second-Pw-10" });
    expect(open().password).toBe("Second-Pw-10");
    vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 4).toString("base64"));
    expect(open).toThrow(/save them again/);
    expect((await post(`/connections/${id}/sign-in/remove`)).statusCode).toBe(200);
    expect(open).toThrow(/an owner can save them/);
    expect(await audits()).toEqual(expect.arrayContaining(["connection.sign_in_save", "connection.sign_in_remove"]));
  });

  it("say what is missing: no saved details, or no ENCRYPTION_KEY", async () => {
    const id = await add();
    await post(`/connections/${id}/approve`);
    const missing = await post("/inspections", { connectionId: id, path: "/", signIn: true });
    expect([missing.statusCode, missing.json().error]).toEqual([409, expect.stringContaining("needs sign-in details")]);
    vi.stubEnv("ENCRYPTION_KEY", "");
    const unset = await post(`/connections/${id}/sign-in`, SIGN_IN);
    expect([unset.statusCode, unset.json().error]).toEqual([503, expect.stringContaining("env:init")]);
    // The demo site keeps working without any key.
    const local = await add("http://localhost:4100");
    expect((await post("/inspections", { connectionId: local, path: "/students", signIn: true })).statusCode).toBe(202);
    expect(inspected.at(-1)?.signIn).toMatchObject({ username: "demo" });
  });
});
