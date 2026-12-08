import { openDatabase, runMigrations } from "@website-to-agent/database";
import { createMcpKey, type KeyRole } from "@website-to-agent/auth";

/** Test helper: create an API key for `tenant` directly in the database file and return auth headers. */
export function keyHeaders(dbPath: string, tenant: string, role: KeyRole = "owner"): { "x-mcp-key": string } {
  const db = openDatabase(dbPath);
  try {
    runMigrations(db);
    const { plaintext } = createMcpKey(db, tenant, `${role}-test-key`, role, "test");
    return { "x-mcp-key": plaintext };
  } finally {
    db.close();
  }
}
