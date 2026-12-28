// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFINITION, fail, me, publicWebsite, renderApp, version, website, workflow, type Routes } from "../test/render.js";

const text = (el: Element | null) => el?.textContent ?? "";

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
