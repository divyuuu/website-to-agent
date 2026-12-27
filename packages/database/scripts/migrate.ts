import { loadDotEnv } from "@website-to-agent/config";
import { openDatabase, runMigrations, databasePathFromEnv } from "../src/index.js";

loadDotEnv();

const path = databasePathFromEnv();
const db = openDatabase(path);
runMigrations(db);
db.close();
console.log(`Migrated SQLite database at ${path}`);
