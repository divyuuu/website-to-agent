import { describe, expect, it } from "vitest";
import {
  assertTransition,
  canTransition,
  isVersionStatus,
  liveVersion,
  pendingVersion,
  summarizeStatus,
} from "./approval.js";

describe("version approval lifecycle", () => {
  it("allows proposed -> approved and proposed -> rejected only", () => {
    expect(canTransition("proposed", "approved")).toBe(true);
    expect(canTransition("proposed", "rejected")).toBe(true);
    expect(canTransition("approved", "proposed")).toBe(false);
    expect(canTransition("approved", "rejected")).toBe(false);
    expect(canTransition("rejected", "approved")).toBe(false);
    expect(() => assertTransition("rejected", "approved")).toThrow(/Invalid transition/);
  });

  it("recognises version statuses", () => {
    expect(isVersionStatus("approved")).toBe(true);
    expect(isVersionStatus("draft")).toBe(false);
    expect(isVersionStatus(undefined)).toBe(false);
  });

  it("keeps the highest approved version live while a newer one is pending", () => {
    const versions = [
      { version: 1, status: "approved" as const },
      { version: 2, status: "proposed" as const },
    ];
    expect(liveVersion(versions)).toBe(1);
    expect(pendingVersion(versions)).toBe(2);
    expect(summarizeStatus(versions)).toBe("approved");
    expect(liveVersion([...versions.slice(0, 1), { version: 2, status: "approved" }])).toBe(2);
  });

  it("summarises workflows without a live version from the latest version", () => {
    expect(summarizeStatus([])).toBe("draft");
    expect(summarizeStatus([{ version: 1, status: "proposed" }])).toBe("proposed");
    expect(
      summarizeStatus([
        { version: 1, status: "rejected" },
        { version: 2, status: "proposed" },
      ])
    ).toBe("proposed");
    expect(summarizeStatus([{ version: 1, status: "rejected" }])).toBe("rejected");
    expect(liveVersion([{ version: 1, status: "rejected" }])).toBeNull();
    expect(pendingVersion([{ version: 1, status: "approved" }])).toBeNull();
  });
});
