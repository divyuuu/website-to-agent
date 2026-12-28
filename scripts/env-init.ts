/**
 * pnpm env:init — create <repo>/.env from .env.example with a fresh ENCRYPTION_KEY.
 * An existing .env is kept: only a missing ENCRYPTION_KEY is added. The key is never printed.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initEnv } from "../packages/secrets/src/env-file.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, ".env");
const current = existsSync(file) ? readFileSync(file, "utf8") : null;
const { text, result } = initEnv(current, readFileSync(join(root, ".env.example"), "utf8"));
if (text !== current) writeFileSync(file, text, { mode: 0o600 });
console.log(
  {
    created: "Created .env with a new ENCRYPTION_KEY.",
    added: "Added a new ENCRYPTION_KEY to your .env. Everything else is unchanged.",
    kept: "Your .env already has an ENCRYPTION_KEY. Nothing was changed.",
  }[result]
);
if (result !== "kept") console.log("Back it up: without this key, saved website sign-ins have to be entered again.");
