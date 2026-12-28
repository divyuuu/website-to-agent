import { describe, expect, it } from "vitest";
import type { SiteInspection } from "./schemas.js";
import {
  describeStep,
  diffDefinitions,
  draftFromInspection,
  emptyDefinition,
  issuesOf,
  newStep,
  suggestedName,
  syncDefinition,
  toName,
  toNameWhileTyping,
  workflowDefinitionSchema,
  type StepKind,
} from "./definition.js";

const PAGE: SiteInspection = {
  path: "/students",
  title: "Students",
  controls: [
    { role: "heading", name: "Student Results" },
    { role: "textbox", name: "Student ID" },
    { role: "button", name: "Mark viewed" },
    { role: "button", name: "Search" },
  ],
  tables: [{ headers: ["ID", "Name", "Name", "!!"], rowCount: 4 }],
  links: [],
  lists: [],
  asksForSignIn: false,
};

const QUOTES: SiteInspection["lists"][number] = {
  item: ".quote",
  count: 10,
  fields: [
    { name: "text", selector: '[itemprop="text"]', sample: "It is better" },
    { name: "Tag", selector: ".tag", sample: "love" },
    { name: "tag", selector: "a.tag", sample: "love" },
  ],
};

describe("draftFromInspection", () => {
  it("drafts a valid workflow and clicks only the search button", () => {
    const def = draftFromInspection("search_students", PAGE, "/students", true);
    expect(workflowDefinitionSchema.safeParse(def).success).toBe(true);
    expect(def.steps.map(describeStep)).toEqual([
      "Open /students",
      "Fill in “Student ID” with student_id",
      "Click “Search”",
      "Check that “Student Results” is shown",
      "Read id, name, name_2, column from the results table",
    ]);
    expect(def.inputs).toEqual({ student_id: { type: "string", required: true, maxLength: 40 } });
    expect(def.preconditions).toEqual(["authenticated_session"]);
  });

  it("never suggests clicking a button that is not clearly a search", () => {
    const page = { ...PAGE, controls: PAGE.controls.filter((c) => c.name !== "Search") };
    expect(JSON.stringify(draftFromInspection("x", page, "/", false))).not.toContain("Mark viewed");
  });

  it("reads a list when the page has no table", () => {
    const def = draftFromInspection("x", { ...PAGE, controls: [], tables: [], lists: [{ ...QUOTES, fields: [] }, QUOTES] }, "/tag/love/", false);
    expect(workflowDefinitionSchema.safeParse(def).success).toBe(true);
    expect(def.output.fields).toEqual(["text", "tag", "tag_2"]);
    expect(describeStep(def.steps[1])).toBe("Read text, tag, tag_2 from every “.quote” on the page (at most 50)");
  });

  it("prefers the table when a page has both", () => {
    expect(JSON.stringify(draftFromInspection("x", { ...PAGE, lists: [QUOTES] }, "/", false))).not.toContain("extractList");
  });

  it("copes with a page that has nothing on it", () => {
    const def = draftFromInspection("x", { ...PAGE, controls: [], tables: [] }, "/", false);
    expect(def.steps).toEqual([{ navigate: "/" }]);
    expect(issuesOf(def)).toEqual([]);
  });
});

describe("editing helpers", () => {
  it("makes valid names, also while typing", () => {
    expect(toName("Student ID")).toBe("student_id");
    expect(toName("  42 % ")).toBe("value");
    expect(toNameWhileTyping("student_")).toBe("student_");
    expect(toNameWhileTyping("1 Total Score")).toBe("total_score");
  });

  it("keeps inputs in step with the fields that use them", () => {
    const def = { ...emptyDefinition("x"), inputs: { old: { type: "string" as const, required: true, maxLength: 9 }, query: { type: "string" as const, required: false, maxLength: 7 } } };
    const next = syncDefinition({ ...def, steps: [newStep("fill")] });
    expect(next.inputs).toEqual({ query: { type: "string", required: false, maxLength: 7 } });
  });

  it("turns a gap in the page path into a required input, and drops it again", () => {
    const optional = { ...emptyDefinition("x"), inputs: { tag: { type: "string" as const, required: false, maxLength: 7 } } };
    const def = syncDefinition({ ...optional, steps: [{ navigate: "/tag/{tag}/" }] });
    expect(def.inputs).toEqual({ tag: { type: "string", required: true, maxLength: 7 } });
    expect(issuesOf(def)).toEqual([]);
    expect(syncDefinition({ ...def, steps: [{ navigate: "/tag/love/" }] }).inputs).toEqual({});
  });

  it("explains an unfinished list step without repeating itself", () => {
    const issues = (extractList: object) => issuesOf(syncDefinition({ ...emptyDefinition("x"), steps: [{ extractList } as never] }));
    expect(issuesOf(syncDefinition({ ...emptyDefinition("x"), steps: [newStep("extractList")] }))).toEqual([
      "Step 1: say which items to read, for example .quote",
      "Step 1: give every field a name and a CSS selector",
    ]);
    expect(issues({ item: ".quote", fields: { "": ".text" }, limit: 50 })).toEqual(["Step 1: give every field a name and a CSS selector"]);
    expect(issues({ item: ".quote", fields: { text: ".text" }, limit: 0 })).toEqual(["Step 1: read between 1 and 200 items"]);
    expect(issues({ item: ".quote", fields: { text: ".text" }, limit: 50 })).toEqual([]);
  });

  it("suggests a tool name from the website", () => {
    const demo = "http://demo-site:4100";
    expect(suggestedName({ baseUrl: "https://quotes.toscrape.com" }, demo)).toBe("read_quotes");
    expect(suggestedName({ baseUrl: "https://www.4ever-shop.example" }, null)).toBe("read_ever_shop");
    expect(suggestedName({ baseUrl: "http://localhost:8080" }, demo)).toBe("read_localhost");
    expect(suggestedName({ baseUrl: demo }, demo)).toBe("search_students");
  });

  it("explains what is missing in every new step", () => {
    for (const kind of ["fill", "select", "click", "waitFor", "assert"] as StepKind[]) {
      const def = syncDefinition({ ...emptyDefinition("x"), steps: [{ navigate: "/" }, newStep(kind)] });
      expect(issuesOf(def), kind).toEqual(["Step 2: choose or type the element name"]);
    }
    expect(issuesOf(syncDefinition({ ...emptyDefinition("x"), steps: [newStep("extract")] }))).toEqual(["Step 1: fill in every column header"]);
    expect(issuesOf({ ...emptyDefinition("Bad Name") })[0]).toMatch(/^Name: use lowercase/);
    expect(issuesOf({ ...emptyDefinition("x"), steps: [{ navigate: "https://evil.example" }] })[0]).toMatch(/^Step 1: navigate must be/);
    const unnamed = syncDefinition({ ...emptyDefinition("x"), steps: [{ fill: { locator: { role: "textbox", name: "Q" }, valueFrom: "inputs." } }] });
    expect(issuesOf(unnamed)).toEqual(["Step 1: give the input a name"]);
  });

  it("diffs two versions line by line", () => {
    const lines = diffDefinitions({ a: 1, b: 2 }, { a: 1, b: 3 });
    expect(lines.filter((l) => l.kind === "removed").map((l) => l.text.trim())).toEqual(['"b": 2']);
    expect(lines.filter((l) => l.kind === "added").map((l) => l.text.trim())).toEqual(['"b": 3']);
    expect(diffDefinitions({ a: 1 }, { a: 1 }).every((l) => l.kind === "same")).toBe(true);
  });
});
