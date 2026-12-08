import type { DatabaseSync } from "node:sqlite";
import { createMcpKey, isValidTenantId } from "./index.js";

export interface OwnerKeyArgs {
  tenantId: string;
  name: string;
}

/** Parse `--tenant <id> [--name <label>]` (also `--tenant=<id>`). Throws with a usage message. */
export function parseOwnerKeyArgs(argv: string[]): OwnerKeyArgs {
  const values: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;
    const match = /^--(tenant|name)(?:=(.*))?$/.exec(arg);
    if (!match) throw new Error(`unknown argument: ${arg}`);
    const value = match[2] ?? argv[++i];
    if (value === undefined) throw new Error(`missing value for --${match[1]}`);
    values[match[1]] = value;
  }
  const tenantId = (values.tenant ?? "").trim();
  if (!isValidTenantId(tenantId)) {
    throw new Error("--tenant is required: 1-64 letters, digits, '_' or '-', starting with a letter or digit");
  }
  const name = (values.name ?? "owner-bootstrap").trim().slice(0, 80);
  if (!name) throw new Error("--name must not be empty");
  return { tenantId, name };
}

/** Create an owner key for a tenant (creating the tenant if needed). Audited with actor "cli". */
export function createOwnerKey(db: DatabaseSync, args: OwnerKeyArgs): { id: string; plaintext: string } {
  return createMcpKey(db, args.tenantId, args.name, "owner", "cli");
}
