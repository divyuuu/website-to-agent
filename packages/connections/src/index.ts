import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { decrypt, encrypt, encryptionKeyFromEnv, EncryptionUnavailable } from "@website-to-agent/secrets/encryption.js";
import { pathSchema } from "@website-to-agent/workflow-engine/schema.js";
import { DEMO_SIGN_IN, type SignIn } from "@website-to-agent/workflow-engine/session.js";
import { parseSite, sitePolicyFromEnv } from "@website-to-agent/workflow-engine/site-policy.js";

/** Sign-in details of connected websites: written by owners, opened only to run a workflow or an inspection. */

export { EncryptionUnavailable };

export const signInSchema = z
  .object({ path: pathSchema, username: z.string().min(1).max(200), password: z.string().min(1).max(200) })
  .strict();

/** No usable sign-in details. The message tells the user what to do. */
export class SignInMissing extends Error {}

/** Fails at start, instead of on the first run, when the connection settings are malformed. */
export function checkConnectionConfig(): void {
  encryptionKeyFromEnv();
  sitePolicyFromEnv();
}

const secretSchema = signInSchema.pick({ username: true, password: true });
const contextOf = (tenantId: string, connectionId: string) => `sign-in:${tenantId}:${connectionId}`;

function requireKey(): Buffer {
  const key = encryptionKeyFromEnv();
  if (!key) throw new EncryptionUnavailable("set ENCRYPTION_KEY to save sign-in details (run `pnpm env:init`, then restart)");
  return key;
}

export function saveSignIn(db: DatabaseSync, tenantId: string, connectionId: string, signIn: SignIn, actor: string): void {
  const secret = encrypt(JSON.stringify({ username: signIn.username, password: signIn.password }), requireKey(), contextOf(tenantId, connectionId));
  db.prepare(
    `INSERT INTO connection_sign_ins (connection_id, tenant_id, path, secret, updated_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(connection_id) DO UPDATE SET path = excluded.path, secret = excluded.secret, updated_by = excluded.updated_by, updated_at = datetime('now')
     WHERE tenant_id = excluded.tenant_id`
  ).run(connectionId, tenantId, signIn.path, secret, actor);
}

export function removeSignIn(db: DatabaseSync, tenantId: string, connectionId: string): boolean {
  return db.prepare("DELETE FROM connection_sign_ins WHERE connection_id = ? AND tenant_id = ?").run(connectionId, tenantId).changes > 0;
}

/**
 * The details to sign in with. Websites on this computer and operator-listed internal sites
 * fall back to the public login of the bundled demo site; public websites never do.
 */
export function signInFor(db: DatabaseSync, tenantId: string, connectionId: string, baseUrl: string): SignIn {
  const row = db
    .prepare("SELECT path, secret FROM connection_sign_ins WHERE connection_id = ? AND tenant_id = ?")
    .get(connectionId, tenantId) as { path: string; secret: string } | undefined;
  if (row) {
    const opened = decrypt(row.secret, requireKey(), contextOf(tenantId, connectionId));
    return { path: row.path, ...secretSchema.parse(JSON.parse(opened)) };
  }
  if (parseSite(baseUrl).kind === "public") {
    throw new SignInMissing("this website needs sign-in details; an owner can save them on the Websites page");
  }
  return DEMO_SIGN_IN;
}
