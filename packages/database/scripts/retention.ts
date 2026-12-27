import { loadDotEnv } from "@website-to-agent/config";
import { databasePathFromEnv, deleteOldHistory, openDatabase, runMigrations } from "../src/index.js";

loadDotEnv();

const days = Number(process.env.EXEC_RETENTION_DAYS?.trim() || "90");
const path = databasePathFromEnv();
const db = openDatabase(path);
runMigrations(db);
const deleted = deleteOldHistory(db, days);
db.close();
console.log(
  `Retention: deleted ${deleted.executions} runs and ${deleted.inspections} inspections older than ${days}d at ${path}. Audit events retained.`
);
