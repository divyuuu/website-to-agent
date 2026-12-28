import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encryptionKeyFromEnv } from "./encryption.js";
import { initEnv } from "./env-file.js";

const example = readFileSync(new URL("../../../.env.example", import.meta.url), "utf8");
const keyIn = (text: string) => encryptionKeyFromEnv({ ENCRYPTION_KEY: /^ENCRYPTION_KEY=(.*)$/m.exec(text)?.[1] });

describe("env:init", () => {
  it("creates a working file from the example, with a different key each time", () => {
    const first = initEnv(null, example);
    expect(first.result).toBe("created");
    expect(keyIn(first.text)).toHaveLength(32);
    expect(first.text).toContain("API_PORT=3000");
    expect(initEnv(null, example).text).not.toBe(first.text);
  });

  it("adds a missing key and leaves the rest of an existing file alone", () => {
    for (const current of ["API_PORT=3100\n", "API_PORT=3100", "API_PORT=3100\n# ENCRYPTION_KEY=\n", "API_PORT=3100\r\nENCRYPTION_KEY=\r\n"]) {
      const { text, result } = initEnv(current, example);
      expect(result).toBe("added");
      expect(text).toContain("API_PORT=3100");
      expect(text).not.toContain("LOG_LEVEL");
      expect(keyIn(text.replace(/\r/g, ""))).toHaveLength(32);
    }
  });

  it("never replaces an existing key", () => {
    const current = "ENCRYPTION_KEY=already-here\n";
    expect(initEnv(current, example)).toEqual({ text: current, result: "kept" });
  });
});
