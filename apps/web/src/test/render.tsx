import { QueryClient } from "@tanstack/react-query";
import { cleanup, configure, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, vi, type MockInstance } from "vitest";
import { App } from "../app.js";
import type { Role } from "../lib/schemas.js";

// Long form flows take seconds in jsdom, and twice that on a busy machine.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 4_000 });

// React reports real mistakes (duplicate keys, updates after unmount) only through console.error.
let consoleError: MockInstance<typeof console.error>;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  const messages = consoleError.mock.calls.map((args) => args.map(String).join(" "));
  consoleError.mockRestore();
  expect(messages, "console errors").toEqual([]);
});

type Reply = object | { status: number; body: object } | "pending" | "offline";
export type Routes = Record<string, Reply | ((body: unknown, url: URL) => Reply)>;
export interface Call {
  route: string;
  url: string;
  body: unknown;
  key: string;
}

/** Answers fetch from a `"METHOD /path"` map and records every call. Unknown routes fail the test loudly. */
export function mockApi(routes: Routes): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, "http://localhost");
    const route = `${init.method ?? "GET"} ${url.pathname}`;
    const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ route, url: input, body, key: (init.headers as Record<string, string>)["x-mcp-key"] });
    const entry = routes[route];
    if (entry === undefined) throw new Error(`no mock for ${route}`);
    const reply = typeof entry === "function" ? (entry as (b: unknown, u: URL) => Reply)(body, url) : entry;
    if (reply === "pending") return new Promise<Response>(() => undefined);
    if (reply === "offline") throw new TypeError("Failed to fetch");
    const { status, body: json } = "status" in reply && "body" in reply ? (reply as { status: number; body: object }) : { status: 200, body: { ok: true, ...reply } };
    return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
  });
  return calls;
}

export const fail = (status: number, error: string, extra: object = {}) => ({ status, body: { ok: false, error, ...extra } });

export function me(role: Role) {
  return { tenantId: "acme", role, keyId: "k-me", keyName: "laptop", mcpUrl: "http://localhost:3001/mcp", demoSite: "http://localhost:4100", aiDrafting: false };
}

/** Renders the whole app at `path`, already signed in with `role`. */
export function renderApp(path: string, role: Role, routes: Routes = {}) {
  sessionStorage.setItem("w2a.key", "w2a_test");
  const calls = mockApi({ "GET /me": me(role), ...routes });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup({ delay: null });
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <App client={client} />
    </MemoryRouter>
  );
  return { calls, user, ...view };
}

export const DEFINITION = {
  name: "search_students",
  version: 1,
  risk: "read_only",
  inputs: { student_id: { type: "string", required: true, maxLength: 40 } },
  preconditions: ["authenticated_session"],
  steps: [
    { navigate: "/students" },
    { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
    { click: { locator: { role: "button", name: "Search" } } },
    { extract: { fields: ["id", "name"], columns: { id: "ID", name: "Name" } } },
  ],
  output: { type: "object", fields: ["id", "name"] },
};

export function workflow(overrides: object = {}, versions: object[] = [version(1, "approved")]) {
  return {
    workflow: {
      id: "w1",
      stableName: "search_students",
      status: "approved",
      connectionId: "c1",
      liveVersion: 1,
      pendingVersion: null,
      baseUrl: "http://localhost:4100",
      connectionStatus: "active",
      ...overrides,
    },
    versions,
  };
}

export function website(overrides: object = {}) {
  return {
    id: "c1",
    baseUrl: "http://localhost:4100",
    status: "active",
    kind: "local",
    createdAt: "2026-12-28 10:00:00",
    approvedAt: "2026-12-28 10:00:00",
    signInSavedAt: null,
    signInPath: null,
    workflowCount: 0,
    ...overrides,
  };
}

/** A public website, still waiting for an owner. */
export const publicWebsite = (overrides: object = {}) => website({ id: "c2", baseUrl: "https://quotes.example.com", kind: "public", status: "pending", approvedAt: null, ...overrides });

export function version(n: number, status: string, definition: object = {}) {
  return { version: n, status, approvedBy: null, approvedAt: null, createdAt: "2026-12-28 10:00:00", aiAssisted: false, definition: { ...DEFINITION, version: n, ...definition } };
}

export function run(overrides: object = {}) {
  return {
    id: "r1",
    status: "succeeded",
    durationMs: 1430,
    error: null,
    createdAt: "2026-12-28 10:00:00",
    version: 1,
    workflowId: "w1",
    workflowName: "search_students",
    ...overrides,
  };
}
