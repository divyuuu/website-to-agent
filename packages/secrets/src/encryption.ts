import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encryption at rest for website sign-in details: AES-256-GCM with a random nonce.
 * `context` (tenant and connection) is authenticated, so a stored value cannot be
 * copied to another row and still open.
 */

export class EncryptionUnavailable extends Error {}

const VERSION = "v1";

/** Reads ENCRYPTION_KEY: 32 random bytes as base64 or hex. Null when it is not set. */
export function encryptionKeyFromEnv(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = env.ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : /^[A-Za-z0-9+/]{43}=$/.test(raw) ? Buffer.from(raw, "base64") : null;
  if (!key) throw new EncryptionUnavailable("ENCRYPTION_KEY must be 32 random bytes, as base64 or hex (run `pnpm env:init`)");
  return key;
}

export function newEncryptionKey(): string {
  return randomBytes(32).toString("base64");
}

export function encrypt(plain: string, key: Buffer, context: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(context, "utf8"));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, nonce.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

export function decrypt(stored: string, key: Buffer, context: string): string {
  const [version, nonce, tag, body] = stored.split(".");
  try {
    if (version !== VERSION) throw new Error("unknown format");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(nonce, "base64"), { authTagLength: 16 })
      .setAAD(Buffer.from(context, "utf8"))
      .setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new EncryptionUnavailable("saved sign-in details cannot be opened; save them again (was ENCRYPTION_KEY changed?)");
  }
}
