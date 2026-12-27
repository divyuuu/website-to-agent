/**
 * pnpm keys:create-owner --tenant <id> [--name <label>]
 * Creates an owner API key in the configured database and prints the secret once.
 */
import { loadDotEnv } from "@website-to-agent/config";
import { databasePathFromEnv, openDatabase, runMigrations } from "@website-to-agent/database";
import { createOwnerKey, parseOwnerKeyArgs } from "../src/owner-key.js";

loadDotEnv();

let args;
try {
  args = parseOwnerKeyArgs(process.argv.slice(2));
} catch (err) {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  console.error("usage: pnpm keys:create-owner --tenant <id> [--name <label>]");
  process.exit(2);
}

const path = databasePathFromEnv();
const db = openDatabase(path);
try {
  runMigrations(db);
  const { id, plaintext } = createOwnerKey(db, args);
  console.log(`Owner key created for tenant "${args.tenantId}" (id ${id}, database ${path}).`);
  console.log("Copy the secret now. It is stored only as a hash and is not shown again:");
  console.log("");
  console.log(`  ${plaintext}`);
  console.log("");
  console.log("Use it as the x-mcp-key header, or paste it into the dashboard's sign-in page (/app).");
} finally {
  db.close();
}
