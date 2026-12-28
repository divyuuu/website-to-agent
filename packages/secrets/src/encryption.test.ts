import { describe, expect, it } from "vitest";
import { decrypt, encrypt, encryptionKeyFromEnv, EncryptionUnavailable, newEncryptionKey } from "./encryption.js";

const key = Buffer.alloc(32, 7);

describe("encryption", () => {
  it("round-trips, never stores the plain text, and never repeats itself", () => {
    const stored = encrypt("pässwörd-123", key, "t1:c1");
    expect(decrypt(stored, key, "t1:c1")).toBe("pässwörd-123");
    expect(stored).not.toContain("123");
    expect(encrypt("pässwörd-123", key, "t1:c1")).not.toBe(stored);
  });

  it("refuses a changed value, another key, another row and unknown formats", () => {
    const stored = encrypt("secret", key, "t1:c1");
    const [v, nonce, tag, body] = stored.split(".");
    const flip = (b64: string) => {
      const bytes = Buffer.from(b64, "base64");
      bytes[0] ^= 1;
      return bytes.toString("base64");
    };
    const changed = [[v, flip(nonce), tag, body], [v, nonce, flip(tag), body], [v, nonce, tag, flip(body)], [v, nonce, tag.slice(0, 8), body], ["v2", nonce, tag, body], ["x"]];
    for (const parts of changed) expect(() => decrypt(parts.join("."), key, "t1:c1")).toThrow(EncryptionUnavailable);
    expect(() => decrypt(stored, Buffer.alloc(32, 8), "t1:c1")).toThrow(EncryptionUnavailable);
    expect(() => decrypt(stored, key, "t2:c1")).toThrow(EncryptionUnavailable);
  });

  it("reads the key from the environment and rejects weak ones without repeating them", () => {
    expect(encryptionKeyFromEnv({})).toBeNull();
    expect(encryptionKeyFromEnv({ ENCRYPTION_KEY: newEncryptionKey() })).toHaveLength(32);
    expect(encryptionKeyFromEnv({ ENCRYPTION_KEY: "ab".repeat(32) })).toHaveLength(32);
    for (const bad of ["changeme", "a".repeat(32), Buffer.alloc(16).toString("base64")]) {
      let message = "";
      try {
        encryptionKeyFromEnv({ ENCRYPTION_KEY: bad });
      } catch (err) {
        message = String(err);
      }
      expect(message).toContain("32 random bytes");
      expect(message).not.toContain(bad);
    }
  });
});
