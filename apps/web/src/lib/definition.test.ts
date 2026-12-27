import { describe, expect, it } from "vitest";
import type { SiteInspection } from "./schemas.js";
import {
  describeStep,
  diffDefinitions,
  draftFromInspection,
  emptyDefinition,
  issuesOf,
  newStep,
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
  asksForSignIn: false,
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
