// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFINITION, fail, me, publicWebsite, renderApp, run, version, website, workflow, type Routes } from "../test/render.js";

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
    name: "websites",
    path: "/websites",
    route: "GET /connections",
    empty: [{ connections: [] }, /No websites yet/],
    ready: [{ connections: [website()] }, /On this computer/],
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
    lists: [] as object[],
    asksForSignIn: false,
  };
  const inspection = (o: object) => ({ inspection: { id: "i1", path: "/students", signedIn: true, status: "succeeded", error: null, result: page, ...o } });
  const base: Routes = {
    "GET /connections": { connections: [website()] },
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
    ["a rate limit", { "POST /inspections": fail(429, "rate_limited") }, /Too many requests/],
    ["a sign-in page", { "GET /inspections/i1": inspection({ result: { ...page, asksForSignIn: true } }) }, /asks for a sign-in/],
    ["an empty page", { "GET /inspections/i1": inspection({ result: { ...page, controls: [], tables: [] } }) }, /Nothing usable/],
  ])("explains %s", async (_name, routes, message) => {
    const { user } = renderApp("/setup", "owner", { ...base, ...(routes as Routes) });
    await user.click(await screen.findByRole("button", { name: "Use this website" }));
    await user.click(screen.getByRole("button", { name: "Inspect page" }));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("explains an address that is not allowed", async () => {
    const { user } = renderApp("/setup", "owner", { "GET /connections": { connections: [] }, "POST /connections": fail(400, "Public websites must use https") });
    await user.click(await screen.findByRole("button", { name: "Add website" }));
    expect(text(await screen.findByRole("alert"))).toContain("Public websites must use https");
  });

  it("does not connect the same website twice", async () => {
    const { user, calls } = renderApp("/setup", "owner", base);
    await screen.findByRole("button", { name: "Use this website" });
    await user.type(screen.getByLabelText("Or add another address"), "/some/page");
    await user.click(screen.getByRole("button", { name: "Add website" }));
    expect(await screen.findByLabelText("Page path")).toBeTruthy();
    expect(calls.some((c) => c.route === "POST /connections")).toBe(false);
  });

  describe("with AI", () => {
    const on: Routes = { "GET /me": { ...me("owner"), aiDrafting: true } };
    const aiSteps = [
      { navigate: "/students" },
      { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
      { extract: { fields: ["name"], columns: { name: "Name" } } },
    ];
    const answer = (id: string, name: string, steps: object[] = aiSteps) => ({ id, model: "m", definition: { ...DEFINITION, name, steps, output: { type: "object", fields: ["name"] } } });
    const badges = () => screen.queryAllByText("AI suggestion").length;
    const ask = async (user: Awaited<ReturnType<typeof toTask>>["user"], button = "Draft with AI") => {
      if (button === "Draft with AI") await user.type(screen.getByLabelText(/Describe the task/), " Find a name by ID ");
      await user.click(screen.getByRole("button", { name: button }));
    };

    it("drafts, marks its steps, and tells the reviewer", async () => {
      const { user, calls } = await toTask("owner", { ...on, "POST /inspections/i1/draft": answer("d1", "find_name") });
      expect(screen.getByText(/are sent to the AI provider/)).toBeTruthy();
      expect(badges()).toBe(0);
      await ask(user);
      expect(await screen.findByText("The AI suggested 3 steps.")).toBeTruthy();
      expect(calls.find((c) => c.route.endsWith("/draft"))?.body).toEqual({ task: "Find a name by ID" });
      expect(screen.getByLabelText("Tool name")).toHaveProperty("value", "find_name");
      expect(text(screen.getByRole("region", { name: "Changes", hidden: true }))).toContain('+   "name": "find_name"');
      expect(badges()).toBe(3);
      await user.type(screen.getByLabelText("Input name"), "_x");
      expect(badges()).toBe(2);

      await user.click(screen.getByRole("button", { name: "Send for review" }));
      expect(await screen.findByText(/Drafted with AI/)).toBeTruthy();
      expect(calls.find((c) => c.route.endsWith("/propose"))?.body).toMatchObject({ aiDraftId: "d1", definition: { name: "find_name", inputs: { student_id_x: {} } } });
      expect(calls.some((c) => c.route.endsWith("/approve"))).toBe(false);
    });

    it("goes back one draft at a time, and an undone draft leaves no mark", async () => {
      let n = 0;
      const { user, calls } = await toTask("owner", { ...on, "POST /inspections/i1/draft": () => (++n === 1 ? answer("d1", "first") : answer("d2", "second", [aiSteps[0], aiSteps[2]])) });
      await ask(user);
      await screen.findByText("The AI suggested 3 steps.");
      await ask(user, "Draft again");
      await screen.findByText("The AI suggested 2 steps.");
      expect(screen.getByLabelText("Tool name")).toHaveProperty("value", "second");
      const back = () => user.click(screen.getByRole("button", { name: "Go back to the previous steps" }));
      await back();
      expect(screen.getByLabelText("Tool name")).toHaveProperty("value", "first");
      expect(badges()).toBe(3);
      await back();
      expect(screen.getByLabelText("Tool name")).toHaveProperty("value", "search_students");
      expect(badges()).toBe(0);
      await user.click(screen.getByRole("button", { name: "Send for review" }));
      await screen.findByRole("button", { name: "Approve version 1" });
      expect(calls.find((c) => c.route.endsWith("/propose"))?.body).not.toHaveProperty("aiDraftId");
      expect(screen.queryByText(/Drafted with AI/)).toBeNull();
    });

    it("keeps a tool name the user typed", async () => {
      const { user } = await toTask("owner", { ...on, "POST /inspections/i1/draft": answer("d1", "find_name") });
      const name = screen.getByLabelText("Tool name");
      await user.clear(name);
      await user.type(name, "my_tool");
      await ask(user);
      await screen.findByText(/The AI suggested/);
      await ask(user, "Draft again");
      await screen.findByRole("button", { name: "Draft again" });
      expect(screen.getByLabelText("Tool name")).toHaveProperty("value", "my_tool");
    });

    it("locks the steps while it waits, and forgets the answer when the user leaves", async () => {
      const { user } = await toTask("owner", { ...on, "POST /inspections/i1/draft": "pending" });
      await ask(user);
      expect(await screen.findByText(/can take a minute/)).toBeTruthy();
      expect(screen.getByLabelText("Tool name").matches(":disabled")).toBe(true);
      expect(screen.getByRole("button", { name: "Send for review" })).toHaveProperty("disabled", true);
      await user.click(screen.getByRole("button", { name: "Back" }));
      expect(await screen.findByLabelText("Page path")).toBeTruthy();
    });

    it.each([
      [422, "the AI found no way to do this on the page: no grades here", /no grades here/],
      [429, "ai_quota_reached", /daily limit for AI drafts/],
      [503, "ai_disabled", /not set up on this server/],
    ])("explains a %i and keeps the steps", async (status, error, message) => {
      const { user } = await toTask("owner", { ...on, "POST /inspections/i1/draft": fail(status, error) });
      await ask(user);
      expect(text(await screen.findByRole("alert"))).toMatch(message);
      expect(screen.getByRole("listitem", { name: "Step 3: Click" })).toBeTruthy();
      expect(screen.getByLabelText("Tool name").matches(":disabled")).toBe(false);
    });

    it("is not shown without a provider, or when the page was not inspected", async () => {
      await toTask("owner");
      expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
      cleanup();
      const { user } = renderApp("/setup", "owner", { ...base, ...on });
      await user.click(await screen.findByRole("button", { name: "Use this website" }));
      await user.click(screen.getByRole("button", { name: "Skip and write it by hand" }));
      expect(await screen.findByLabelText("Tool name")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
    });

    it("is written on the workflow page too", async () => {
      renderApp("/workflows/w1", "owner", { "GET /workflows/w1": workflow({ pendingVersion: 2 }, [version(1, "approved"), { ...version(2, "proposed"), aiAssisted: true }]) });
      expect(await screen.findByText(/Drafted with AI\. Check that every step/)).toBeTruthy();
      expect(screen.getAllByText(/, drafted with AI/)).toHaveLength(1);
    });
  });

  /** A public website whose state changes the way the server changes it. */
  function publicSite() {
    let site: ReturnType<typeof publicWebsite> | null = null;
    const list = { ...page, path: "/tag/love/", controls: [], tables: [], lists: [{ item: ".quote", count: 10, fields: [{ name: "text", selector: ".text", sample: "Hi" }] }] };
    const routes: Routes = {
      ...base,
      "GET /connections": () => ({ connections: site ? [site] : [] }),
      "POST /connections": () => {
        site = publicWebsite();
        return { id: "c2", baseUrl: "https://quotes.example.com", status: "pending" };
      },
      "POST /connections/c2/approve": () => {
        site = publicWebsite({ status: "active", approvedAt: "2026-12-28 10:00:00" });
        return { status: "active" };
      },
      "POST /connections/c2/sign-in": () => {
        site = publicWebsite({ status: "active", approvedAt: "2026-12-28 10:00:00", signInSavedAt: "2026-12-28 10:00:00", signInPath: "/login" });
        return { status: "active" };
      },
      "GET /inspections/i1": inspection({ result: list }),
    };
    return routes;
  }

  it("connects a public website: approval, sign-in, then a list workflow with a path input", async () => {
    const { user, calls } = renderApp("/setup", "owner", publicSite());
    const address = await screen.findByLabelText("Website address");
    await user.clear(address);
    await user.type(address, "https://quotes.example.com/");
    await user.click(screen.getByRole("button", { name: "Add website" }));
    const approve = await screen.findByRole("button", { name: "Approve website" });
    expect(approve).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("checkbox", { name: "I am allowed to automate this website." }));
    await user.click(approve);

    // Signing in is only offered once details are saved, and saving them does not start an inspection.
    const choice = await screen.findByRole("checkbox", { name: /Sign in first/ });
    expect(choice).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Add them" }));
    await user.type(screen.getByLabelText("User name"), "reader");
    await user.type(screen.getByLabelText("Password"), "pass-1234");
    await user.click(screen.getByRole("button", { name: "Save sign-in details" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Sign in first/ })).toHaveProperty("disabled", false));
    expect(calls.find((c) => c.route === "POST /connections/c2/sign-in")?.body).toEqual({ path: "/login", username: "reader", password: "pass-1234" });
    expect(calls.some((c) => c.route === "POST /inspections")).toBe(false);

    await user.type(screen.getByLabelText("Page path"), "tag/love/");
    await user.click(screen.getByRole("button", { name: "Inspect page" }));
    expect(await screen.findByText(".quote (10 items with text)")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByLabelText("Tool name")).toHaveProperty("value", "read_quotes");
    const path = screen.getByLabelText("Page path");
    await user.clear(path);
    await user.type(path, "/tag/{{tag}/");
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    await screen.findByText(/Read text from every “.quote”/);
    const proposed = calls.find((c) => c.route.endsWith("/propose"))?.body as { definition: { inputs: object; steps: unknown[] } };
    expect(proposed.definition.inputs).toEqual({ tag: { type: "string", required: true, maxLength: 40 } });
    expect(proposed.definition.steps).toEqual([{ navigate: "/tag/{tag}/" }, { extractList: { item: ".quote", fields: { text: ".text" }, limit: 50 } }]);
  });

  it("tells an operator that a public website needs an owner", async () => {
    const { user } = renderApp("/setup", "operator", publicSite());
    await user.click(await screen.findByRole("button", { name: "Add website" }));
    expect(await screen.findByText(/is waiting for approval/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve website" })).toBeNull();
    expect(screen.queryByLabelText("Page path")).toBeNull();
  });

  it("edits a list step by hand", async () => {
    const { user, calls } = await toTask("owner", { "GET /inspections/i1": inspection({ result: { ...page, tables: [], lists: [{ item: ".card", count: 3, fields: [{ name: "title", selector: "h2", sample: "A" }] }] } }) });
    await user.click(screen.getByRole("button", { name: "Add field" }));
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    expect(text(screen.getByRole("alert"))).toContain("give every field a name and a CSS selector");
    const name = screen.getByLabelText("Field 2 name");
    await user.clear(name);
    await user.type(name, "title");
    await user.type(screen.getByLabelText("Field 2 CSS selector"), ".price");
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    await screen.findByRole("button", { name: "Approve version 1" });
    const proposed = calls.find((c) => c.route.endsWith("/propose"))?.body as { definition: { output: object; steps: object[] } };
    expect(proposed.definition.steps.at(-1)).toEqual({ extractList: { item: ".card", fields: { title: "h2", title_2: ".price" }, limit: 50 } });
    expect(proposed.definition.output).toEqual({ type: "object", fields: ["title", "title_2"] });
  });
});

describe("websites", () => {
  const OK = { status: "active" };
  it("lets an owner disable, enable and forget sign-in details", async () => {
    let site = website({ signInSavedAt: "2026-12-28 10:00:00", signInPath: "/login" });
    const { user, calls } = renderApp("/websites", "owner", {
      "GET /connections": () => ({ connections: [site] }),
      "POST /connections/c1/sign-in/remove": () => ((site = website()), OK),
      "POST /connections/c1/disable": () => ((site = website({ status: "disabled" })), OK),
      "POST /connections/c1/enable": () => ((site = website()), OK),
    });
    expect(await screen.findByText(/form at \/login/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove sign-in details" }));
    await user.click(screen.getByRole("button", { name: "Remove details" }));
    expect(await screen.findByText(/The demo login is used/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Disable website" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Disable" }));
    await user.click(await screen.findByRole("button", { name: "Enable website" }));
    expect(await screen.findByRole("button", { name: "Disable website" })).toBeTruthy();
    expect(calls.filter((c) => c.route.startsWith("POST")).map((c) => c.route.split("c1/")[1])).toEqual(["sign-in/remove", "disable", "enable"]);
  });

  it("explains why sign-in details could not be saved, and forgets what was typed", async () => {
    const { user } = renderApp("/websites", "owner", {
      "GET /connections": { connections: [publicWebsite({ status: "active" })] },
      "POST /connections/c2/sign-in": fail(503, "set ENCRYPTION_KEY to save sign-in details"),
    });
    await user.click(await screen.findByRole("button", { name: "Add sign-in details" }));
    await user.type(screen.getByLabelText("User name"), "reader");
    await user.type(screen.getByLabelText("Password"), "pass-1234");
    await user.click(screen.getByRole("button", { name: "Save sign-in details" }));
    expect(text(await screen.findByRole("alert"))).toContain("set ENCRYPTION_KEY");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Add sign-in details" }));
    expect(screen.getByLabelText("Password")).toHaveProperty("value", "");
  });

  it("shows the state to other roles without any buttons", async () => {
    renderApp("/websites", "operator", { "GET /connections": { connections: [publicWebsite(), website({ id: "c3", kind: "not_allowed", baseUrl: "http://localhost:9" })] } });
    expect(await screen.findByText("Waiting for approval")).toBeTruthy();
    expect(screen.getByText(/No longer allowed/)).toBeTruthy();
    for (const name of [/Approve/, /Disable/, /sign-in details/]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("a workflow on an unapproved website cannot run and says why", async () => {
    renderApp("/workflows/w1", "owner", { "GET /workflows/w1": workflow({ connectionStatus: "pending", baseUrl: "https://quotes.example.com" }) });
    expect((await screen.findByRole("link", { name: "Websites page" })).getAttribute("href")).toBe("/websites");
    expect(screen.getByText("It can run once the website is approved.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run workflow" })).toBeNull();
  });

  it("the audit log shows which address was refused", async () => {
    const event = { id: "e1", actor: "key:k1", action: "connection.refuse", target: "intranet.corp", createdAt: "2026-12-28 10:00:00", actorName: "laptop", targetName: null };
    renderApp("/audit", "owner", { "GET /audit-events": { events: [event], nextBefore: null } });
    expect(await screen.findByText("intranet.corp")).toBeTruthy();
  });
});

it("unknown pages offer a way back", async () => {
  renderApp("/nope", "viewer");
  expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
});
