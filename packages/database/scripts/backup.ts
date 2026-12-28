/** pnpm backup — writes a checked copy of the database to BACKUP_DIR. The services can keep running. */
import { loadDotEnv, resolveFromRepoRoot } from "@website-to-agent/config";
import { backupDatabase, databasePathFromEnv, openDatabase } from "../src/index.js";

loadDotEnv();

const db = openDatabase(databasePathFromEnv());
try {
  const { file, deleted } = backupDatabase(db, resolveFromRepoRoot(process.env.BACKUP_DIR?.trim() || "./backups"), Number(process.env.BACKUP_KEEP_DAYS?.trim() || "14"));
  console.log(`Backup written to ${file}.${deleted.length ? ` Deleted old copies: ${deleted.join(", ")}.` : ""}`);
} finally {
  db.close();
}
