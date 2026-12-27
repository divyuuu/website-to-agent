import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { createOwnerKey, parseOwnerKeyArgs } from "./owner-key.js";
import { resolveAuth } from "./index.js";

let dir: string;
let db: DatabaseSync;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-owner-"));
  db = openDatabase(join(dir, "owner.db"));
  runMigrations(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("owner key bootstrap (P7-4)", () => {
  it("parses --tenant and --name in both forms", () => {
    expect(parseOwnerKeyArgs(["--tenant", "default"])).toEqual({ tenantId: "default", name: "owner-bootstrap" });
    expect(parseOwnerKeyArgs(["--", "--tenant=acme", "--name", "laptop"])).toEqual({ tenantId: "acme", name: "laptop" });
  });

  it("rejects a missing or unsafe tenant id and unknown flags", () => {
    expect(() => parseOwnerKeyArgs([])).toThrow(/--tenant is required/);
    expect(() => parseOwnerKeyArgs(["--tenant", "a b"])).toThrow(/--tenant is required/);
    expect(() => parseOwnerKeyArgs(["--tenant", "x".repeat(65)])).toThrow(/--tenant is required/);
    expect(() => parseOwnerKeyArgs(["--tenant"])).toThrow(/missing value/);
    expect(() => parseOwnerKeyArgs(["--role", "owner"])).toThrow(/unknown argument/);
  });

  it("creates a working owner key, audited as the cli", () => {
    const { plaintext, id } = createOwnerKey(db, { tenantId: "default", name: "owner-bootstrap" });
    expect(resolveAuth(db, { "x-mcp-key": plaintext })).toEqual({
      tenantId: "default",
      role: "owner",
      keyId: id,
      viaHeader: false,
    });
    const audit = db.prepare("SELECT actor, action, target FROM audit_events WHERE tenant_id = 'default'").all();
    expect(audit).toEqual([{ actor: "cli", action: "key.create", target: id }]);
  });
});
