/** pnpm restore <file> — replaces the database with a backup. Stop the services first. */
import { resolve } from "node:path";
import { loadDotEnv } from "@website-to-agent/config";
import { databasePathFromEnv, restoreDatabase } from "../src/index.js";

loadDotEnv();

const file = process.argv.slice(2).find((arg) => arg !== "--");
if (!file) {
  console.error("usage: pnpm restore <backup file>   (stop the services first)");
  process.exit(2);
}
try {
  const target = databasePathFromEnv();
  // pnpm runs scripts from the repo root; INIT_CWD is where the command was typed.
  const { replaced } = restoreDatabase(resolve(process.env.INIT_CWD ?? process.cwd(), file), target);
  console.log(`Restored ${target}.${replaced ? ` The replaced database was kept as ${replaced}.` : ""}`);
} catch (err) {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
