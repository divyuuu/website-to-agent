import { loadDotEnv } from "@website-to-agent/config";
import { closeInterruptedRuns, databasePathFromEnv, deleteOldHistory, openDatabase, runMigrations } from "../src/index.js";

loadDotEnv();

const days = Number(process.env.EXEC_RETENTION_DAYS?.trim() || "90");
const path = databasePathFromEnv();
const db = openDatabase(path);
runMigrations(db);
const interrupted = closeInterruptedRuns(db);
const deleted = deleteOldHistory(db, days);
db.close();
console.log(
  `Retention: deleted ${deleted.executions} runs, ${deleted.inspections} inspections and ${deleted.aiDrafts} AI drafts older than ${days}d at ${path}. Closed ${interrupted} interrupted runs. Audit events retained.`
);
