// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fail, me, renderApp, run, version, workflow, type Routes } from "../test/render.js";

const text = (el: Element | null) => el?.textContent ?? "";

/** Every list screen shows the same four states; `ready` is text that only real data produces. */
const LISTS: { name: string; path: string; route: string; extra?: Routes; empty: [object, RegExp]; ready: [object, RegExp] }[] = [
  {
    name: "workflows",
    path: "/workflows",
    route: "GET /workflows",
    empty: [{ workflows: [] }, /No workflows yet/],
    ready: [{ workflows: [workflow().workflow] }, /search_students/],
  },
  {
    name: "run history",
    path: "/runs",
    route: "GET /executions",
    extra: { "GET /workflows": { workflows: [] } },
    empty: [{ executions: [], nextBefore: null }, /No runs yet/],
    ready: [{ executions: [run()], nextBefore: null }, /1\.4 s/],
  },
  {
    name: "API keys",
    path: "/keys",
    route: "GET /mcp-keys",
    empty: [{ keys: [] }, /No keys yet/],
    ready: [{ keys: [{ id: "k1", name: "support-agent", role: "operator", revoked: 0, createdAt: "2026-12-28 10:00:00" }] }, /support-agent/],
  },
  {
    name: "audit log",
    path: "/audit",
    route: "GET /audit-events",
    empty: [{ events: [], nextBefore: null }, /Nothing recorded yet/],
    ready: [
      { events: [{ id: "e1", actor: "key:k1", action: "key.create", target: "k2", createdAt: "2026-12-28 10:00:00", actorName: "laptop", targetName: "viewer-key" }], nextBefore: null },
      /viewer-key/,
    ],
  },
  {
    name: "workflow detail",
    path: "/workflows/w1",
    route: "GET /workflows/w1",
    empty: [workflow({ status: "draft", liveVersion: null }, []), /Nothing proposed yet/],
    ready: [workflow(), /Live: version 1/],
  },
];

describe.each(LISTS)("$name screen", ({ path, route, extra, empty, ready }) => {
  it("shows loading", async () => {
    renderApp(path, "owner", { ...extra, [route]: "pending" });
    expect(text(await screen.findByRole("status"))).toContain("Loading");
  });
  it("shows the empty state", async () => {
    renderApp(path, "owner", { ...extra, [route]: empty[0] });
    expect(await screen.findByText(empty[1])).toBeTruthy();
  });
  it("shows an error, then recovers with Try again", async () => {
    let broken = true;
    const { user } = renderApp(path, "owner", { ...extra, [route]: () => (broken ? fail(500, "database is locked") : ready[0]) });
    expect(text(await screen.findByRole("alert"))).toContain("database is locked");
    broken = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByText(ready[1])).length).toBeGreaterThan(0);
  });
  it("shows the data", async () => {
    renderApp(path, "owner", { ...extra, [route]: ready[0] });
    expect((await screen.findAllByText(ready[1])).length).toBeGreaterThan(0);
  });
});

describe("sign-in", () => {
  it("rejects text that is not a key before asking the server", async () => {
    const { user, calls } = renderApp("/", "owner");
    await screen.findByRole("button", { name: "Sign out" }).then((b) => user.click(b));
    calls.length = 0;
    await user.type(await screen.findByLabelText("API key"), "hello");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(text(screen.getByRole("alert"))).toContain("start with w2a_");
    expect(calls).toEqual([]);
    expect(sessionStorage.getItem("w2a.key")).toBeNull();
  });

  it("explains a refused key and keeps nothing", async () => {
    renderApp("/", "owner", { "GET /me": fail(401, "unauthorized") });
    expect(text(await screen.findByRole("alert"))).toContain("not accepted");
    expect(sessionStorage.getItem("w2a.key")).toBeNull();
  });

  it("says when the server is down, without forgetting the key", async () => {
    renderApp("/", "owner", { "GET /me": "offline" });
    expect(text(await screen.findByRole("alert"))).toContain("Could not reach the server");
    expect(sessionStorage.getItem("w2a.key")).toBe("w2a_test");
  });

  it("signs in with a pasted key and never stores it in localStorage", async () => {
    let ok = false;
    const { user } = renderApp("/", "viewer", {
      "GET /me": () => (ok ? me("viewer") : fail(401, "unauthorized")),
      "GET /workflows": { workflows: [] },
    });
    await screen.findByRole("alert");
    ok = true;
    await user.type(screen.getByLabelText("API key"), " w2a_good ");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Workflows" })).toBeTruthy();
    expect(sessionStorage.getItem("w2a.key")).toBe("w2a_good");
    expect(localStorage.length).toBe(0);
  });
});

describe("roles", () => {
  const routes: Routes = {
    "GET /workflows": { workflows: [workflow().workflow] },
    "GET /workflows/w1": workflow({ pendingVersion: 2 }, [version(1, "approved"), version(2, "proposed")]),
  };
  it("hides what a viewer cannot do", async () => {
    renderApp("/workflows/w1", "viewer", routes);
    await screen.findByText(/Version 2 is waiting for review/);
    const nav = within(screen.getByRole("navigation", { name: "Main", hidden: true }));
    expect(nav.queryByText("API keys")).toBeNull();
    expect(nav.queryByText("New workflow")).toBeNull();
    for (const name of [/Approve/, "Reject", /Disable/, "Run workflow", /Propose/]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByText(/Only an owner can approve/)).toBeTruthy();
  });
  it.each([
    ["/keys", "operator", /Only owners can manage keys/],
    ["/setup", "viewer", /read-only/],
    ["/workflows/w1/propose", "viewer", /read-only/],
  ] as const)("%s explains itself to a %s", async (path, role, message) => {
    renderApp(path, role, routes);
    expect(await screen.findByText(message)).toBeTruthy();
  });
});

describe("workflow detail", () => {
  const two = [version(1, "approved"), version(2, "proposed", { steps: [{ navigate: "/pupils" }] })];
  it("needs the checkbox before approving, then sends the reviewed version", async () => {
    const { user, calls } = renderApp("/workflows/w1", "owner", {
      "GET /workflows/w1": workflow({ pendingVersion: 2 }, two),
      "POST /workflows/w1/approve": {},
    });
    const review = within(await screen.findByRole("region", { name: "Version in review" }));
    const approve = review.getByRole("button", { name: "Approve version 2" });
    expect(approve).toHaveProperty("disabled", true);
    await user.click(review.getByRole("checkbox"));
    await user.click(approve);
    await waitFor(() => expect(calls.find((c) => c.route === "POST /workflows/w1/approve")?.body).toEqual({ version: 2 }));
  });
  it("shows the server's reason when a decision fails", async () => {
    const { user } = renderApp("/workflows/w1", "owner", {
      "GET /workflows/w1": workflow({ pendingVersion: 2 }, two),
      "POST /workflows/w1/reject": fail(409, "cannot reject: no proposed version"),
    });
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    expect(text(await screen.findByRole("alert"))).toContain("cannot reject");
  });
  it("marks changed lines when comparing versions", async () => {
    renderApp("/workflows/w1", "viewer", { "GET /workflows/w1": workflow({ pendingVersion: 2 }, two) });
    const diff = text(await screen.findByRole("region", { name: "Changes" }));
    expect(diff).toMatch(/-\s+"navigate": "\/students"/);
    expect(diff).toMatch(/\+\s+"navigate": "\/pupils"/);
  });
  it("asks before disabling and reports a failure in the dialog", async () => {
    const { user, calls } = renderApp("/workflows/w1", "owner", {
      "GET /workflows/w1": workflow(),
      "POST /workflows/w1/disable": fail(403, "forbidden"),
    });
    await user.click(await screen.findByRole("button", { name: "Disable workflow" }));
    const dialog = within(screen.getByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(calls.some((c) => c.route.endsWith("/disable"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Disable workflow" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Disable" }));
    expect(text(await screen.findByRole("alert"))).toContain("role does not allow");
  });
  it("runs with the typed inputs and shows website text as plain text", async () => {
    const { user, calls } = renderApp("/workflows/w1", "operator", {
      "GET /workflows/w1": workflow(),
      "POST /executions": {
        executionId: "r1",
        status: "succeeded",
        version: 1,
        durationMs: 900,
        extracted: { fields: ["id", "name"], rows: [{ id: "STU-001", name: "<img src=x onerror=alert(1)>" }] },
      },
    });
    await user.type(await screen.findByLabelText("Student id"), "STU-001");
    await user.click(screen.getByRole("button", { name: "Run workflow" }));
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(text(result)).toContain("<img src=x onerror=alert(1)>");
    expect(result.querySelector("img")).toBeNull();
    expect(calls.find((c) => c.route === "POST /executions")?.body).toEqual({ workflowId: "w1", inputs: { student_id: "STU-001" } });
  });
});

describe("run history", () => {
  const workflows = { "GET /workflows": { workflows: [workflow().workflow] } };
  it("filters on the server and loads older pages", async () => {
    const { user, calls } = renderApp("/runs", "viewer", {
      ...workflows,
      "GET /executions": (_b, url) =>
        url.searchParams.get("before")
          ? { executions: [run({ id: "r0", durationMs: 77 })], nextBefore: null }
          : { executions: url.searchParams.get("status") === "running" ? [] : [run()], nextBefore: url.searchParams.get("status") ? null : 9 },
    });
    await user.click(await screen.findByRole("button", { name: "Load older runs" }));
    expect(await screen.findByText("77 ms")).toBeTruthy();
    expect(calls.some((c) => c.url.includes("before=9"))).toBe(true);
    await user.selectOptions(screen.getByLabelText("Status"), "running");
    expect(await screen.findByText("No runs match these filters")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("1.4 s")).toBeTruthy();
  });
  it.each([
    ["result", { result: { fields: ["id"], rows: [{ id: "STU-001" }] } }, /STU-001/],
    ["a truncated result", { result: { fields: ["id"], rows: [{ id: "STU-001" }], truncated: true } }, /Only the first 1 rows/],
    ["an unlabeled v1 result", { result: { fields: ["id"], rows: [["raw cell"]] } }, /raw cell/],
    ["no rows", { result: { fields: ["id"], rows: [] } }, /no matching rows/],
    ["an error", { status: "failed", error: "assertion failed: Results", result: null }, /assertion failed/],
    ["nothing stored", { result: null }, /No result was stored/],
  ])("shows run details with %s", async (_name, overrides, expected) => {
    renderApp("/runs/r1", "viewer", { "GET /executions/r1": { execution: run(overrides) } });
    expect(await screen.findByText(expected)).toBeTruthy();
  });
  it("says when a run does not exist", async () => {
    renderApp("/runs/nope", "viewer", { "GET /executions/nope": fail(404, "execution not found") });
    expect(text(await screen.findByRole("alert"))).toContain("execution not found");
  });
});

describe("API keys", () => {
  const key = { id: "k1", name: "support-agent", role: "operator", revoked: 0, createdAt: "2026-12-28 10:00:00" };
  it("shows a new key once, and revokes after confirmation", async () => {
    let revoked = 0;
    const { user, calls } = renderApp("/keys", "owner", {
      "GET /mcp-keys": () => ({ keys: [{ ...key, revoked }, { ...key, id: "k-me", name: "laptop", role: "owner" }] }),
      "POST /mcp-keys": { id: "k2", plaintext: "w2a_shown_once", role: "viewer" },
      "POST /mcp-keys/k1/revoke": () => ((revoked = 1), {}),
    });
    await user.type(await screen.findByLabelText("Name"), "auditor");
    await user.selectOptions(screen.getByLabelText("Role"), "viewer");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(await screen.findByText("w2a_shown_once")).toBeTruthy();
    expect(calls.find((c) => c.route === "POST /mcp-keys")?.body).toEqual({ name: "auditor", role: "viewer" });
    await user.click(screen.getByRole("button", { name: "I saved it" }));
    expect(screen.queryByText("w2a_shown_once")).toBeNull();

    expect(screen.getByRole("button", { name: "Revoke laptop" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Revoke support-agent" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Revoke key" }));
    expect(await screen.findByText("Revoked")).toBeTruthy();
  });
});

describe("connect an agent", () => {
  it("fills the command with a new key and tests with that key", async () => {
    const { user, calls } = renderApp("/connect", "owner", {
      "POST /mcp-keys": { id: "k2", plaintext: "w2a_agent", role: "operator" },
      "POST /mcp-check": { connected: true, error: null, tools: ["search_students"], latencyMs: 12 },
    });
    expect(text(await screen.findByRole("region", { name: "Claude Code command" }))).toContain("w2a_your_operator_key");
    expect(screen.getByRole("button", { name: "Test connection" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Create an agent key" }));
    await waitFor(() =>
      expect(text(screen.getByRole("region", { name: "Claude Code command" }))).toBe(
        'claude mcp add --transport http website-to-agent http://localhost:3001/mcp --header "x-mcp-key: w2a_agent"'
      )
    );
    await user.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText(/search_students/)).toBeTruthy();
    expect(calls.find((c) => c.route === "POST /mcp-check")?.key).toBe("w2a_agent");
    await user.click(screen.getByRole("tab", { name: "Other MCP clients" }));
    expect(JSON.parse(text(screen.getByRole("region", { name: "MCP client configuration" }))).mcpServers["website-to-agent"].url).toBe("http://localhost:3001/mcp");
  });
  it("explains failures without signing the user out", async () => {
    let reply: object = { connected: false, error: "could not reach the MCP server; is it running?", tools: [], latencyMs: 3 };
    const { user } = renderApp("/connect", "viewer", { "POST /mcp-check": () => reply });
    await user.type(await screen.findByLabelText("Agent key"), "w2a_x");
    await user.click(screen.getByRole("button", { name: "Test connection" }));
    expect(text(await screen.findByRole("alert"))).toContain("is it running?");
    reply = fail(401, "unauthorized");
    await user.click(screen.getByRole("button", { name: "Test connection" }));
    await waitFor(() => expect(text(screen.getByRole("alert"))).toContain("This key was not accepted"));
    expect(screen.queryByRole("button", { name: "Create an agent key" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Connect an agent" })).toBeTruthy();
  });
});

describe("new workflow", () => {
  const page = {
    path: "/students",
    title: "Students",
    controls: [{ role: "textbox", name: "Student ID" }, { role: "button", name: "Search" }],
    tables: [{ headers: ["ID", "Name"], rowCount: 4 }],
    links: [],
    asksForSignIn: false,
  };
  const inspection = (o: object) => ({ inspection: { id: "i1", path: "/students", signedIn: true, status: "succeeded", error: null, result: page, ...o } });
  const base: Routes = {
    "GET /connections": { connections: [{ id: "c1", baseUrl: "http://localhost:4100", status: "active", createdAt: "2026-12-28 10:00:00", workflowCount: 0 }] },
    "POST /inspections": { id: "i1" },
    "GET /inspections/i1": inspection({}),
    "POST /workflows": { id: "w1" },
    "POST /workflows/w1/propose": { version: 1 },
    "POST /workflows/w1/approve": {},
  };
  async function toTask(role: "owner" | "operator", routes: Routes = {}) {
    const app = renderApp("/setup", role, { ...base, ...routes });
    await app.user.click(await screen.findByRole("button", { name: "Use this website" }));
    const path = screen.getByLabelText("Page path");
    await app.user.clear(path);
    await app.user.type(path, "/students");
    await app.user.click(screen.getByRole("checkbox"));
    await app.user.click(screen.getByRole("button", { name: "Inspect page" }));
    await app.user.click(await screen.findByRole("button", { name: "Continue" }));
    return app;
  }

  it("goes from website to approval with a drafted task", async () => {
    const { user, calls } = await toTask("owner");
    expect(calls.find((c) => c.route === "POST /inspections")?.body).toEqual({ connectionId: "c1", path: "/students", signIn: true });
    expect(screen.getByRole("listitem", { name: "Step 3: Click" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    expect(await screen.findByText(/This workflow clicks “Search”/)).toBeTruthy();
    const proposed = calls.find((c) => c.route.endsWith("/propose"))?.body as { definition: { steps: unknown[] } };
    expect(proposed.definition.steps).toHaveLength(4);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Approve version 1" }));
    expect(await screen.findByRole("button", { name: "Run workflow" })).toBeTruthy();
  });

  it("lets an operator propose but not approve", async () => {
    const { user } = await toTask("operator");
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    expect(await screen.findByText("Waiting for an owner.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
  });

  it("edits steps, blocks incomplete ones, and applies valid JSON", async () => {
    const { user, calls } = await toTask("owner");
    await user.selectOptions(screen.getByLabelText("Add a step"), "assert");
    await user.click(screen.getByRole("button", { name: "Add step" }));
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    expect(text(screen.getByRole("alert"))).toContain("Step 5: choose or type the element name");
    expect(calls.some((c) => c.route === "POST /workflows")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Move step 5 up" }));
    await user.click(screen.getByRole("button", { name: "Remove step 4" }));
    const inputName = screen.getByLabelText("Input name");
    await user.clear(inputName);
    await user.type(inputName, "pupil_id");
    expect(inputName).toHaveProperty("value", "pupil_id");

    await user.click(screen.getByRole("tab", { name: "JSON" }));
    const json = screen.getByLabelText("Workflow definition (JSON)") as HTMLTextAreaElement;
    expect(JSON.parse(json.value).inputs).toHaveProperty("pupil_id");
    await user.type(json, "x");
    expect(text(screen.getByRole("alert"))).toContain("not valid JSON");
  });

  it("offers the existing workflow when the name is taken", async () => {
    const { user } = await toTask("owner", { "POST /workflows": fail(409, "stableName already exists", { workflowId: "w9" }) });
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    expect((await screen.findByRole("link", { name: "Open the existing workflow" })).getAttribute("href")).toBe("/workflows/w9");
  });

  it("reuses the created workflow when proposing failed the first time", async () => {
    let failing = true;
    const { user, calls } = await toTask("owner", { "POST /workflows/w1/propose": () => (failing ? fail(500, "try later") : { version: 1 }) });
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    expect(text(await screen.findByRole("alert"))).toContain("try later");
    failing = false;
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    await screen.findByRole("button", { name: "Approve version 1" });
    expect(calls.filter((c) => c.route === "POST /workflows")).toHaveLength(1);
  });

  it.each([
    ["a failed inspection", { "GET /inspections/i1": inspection({ status: "failed", result: null, error: "could not reach the website; is it running?" }) }, /is it running/],
    ["a rate limit", { "POST /inspections": fail(429, "rate_limited") }, /Too many runs/],
    ["a sign-in page", { "GET /inspections/i1": inspection({ result: { ...page, asksForSignIn: true } }) }, /asks for a sign-in/],
    ["an empty page", { "GET /inspections/i1": inspection({ result: { ...page, controls: [], tables: [] } }) }, /Nothing usable/],
  ])("explains %s", async (_name, routes, message) => {
    const { user } = renderApp("/setup", "owner", { ...base, ...(routes as Routes) });
    await user.click(await screen.findByRole("button", { name: "Use this website" }));
    await user.click(screen.getByRole("button", { name: "Inspect page" }));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("explains an address that is not allowed", async () => {
    const { user } = renderApp("/setup", "owner", { "GET /connections": { connections: [] }, "POST /connections": fail(400, "baseUrl must be an http localhost URL") });
    await user.click(await screen.findByRole("button", { name: "Add website" }));
    expect(text(await screen.findByRole("alert"))).toContain("Use an address like http://localhost:4100");
  });
});

it("unknown pages offer a way back", async () => {
  renderApp("/nope", "viewer");
  expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
});
