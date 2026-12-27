import { describe, expect, it } from "vitest";
import { redactDeep, redactText } from "./index.js";

describe("secrets redaction", () => {
  it("redacts keys, sessions, and passwords", () => {
    const raw = 'key w2a_abc123 session w2a_session=demo {"password": "hunter2"} Authorization: Bearer xyz';
    const out = redactText(raw);
    expect(out).not.toContain("w2a_abc123");
    expect(out).not.toContain("hunter2");
    expect(out).toContain("[redacted]");
  });

  it("leaves normal text alone", () => {
    expect(redactText("hello STU-001")).toBe("hello STU-001");
  });
});

describe("redactDeep", () => {
  it("redacts strings at any depth and leaves everything else alone", () => {
    const input = { a: ["password=x", 1, null, true], b: { c: "w2a_abc123", d: undefined } };
    expect(redactDeep(input)).toEqual({ a: ["[redacted]", 1, null, true], b: { c: "[redacted]", d: undefined } });
    expect(input.b.c).toBe("w2a_abc123");
  });
});
