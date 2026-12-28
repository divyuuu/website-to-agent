import { newEncryptionKey } from "./encryption.js";

const KEY_LINE = /^#?[ \t]*ENCRYPTION_KEY[ \t]*=.*$/m;

/** Text for .env: built from the example, or the current text with only a missing ENCRYPTION_KEY added. */
export function initEnv(current: string | null, example: string): { text: string; result: "created" | "added" | "kept" } {
  if (current !== null && /^[ \t]*ENCRYPTION_KEY[ \t]*=[ \t]*\S/m.test(current)) return { text: current, result: "kept" };
  const base = current ?? example;
  const line = `ENCRYPTION_KEY=${newEncryptionKey()}`;
  const text = KEY_LINE.test(base) ? base.replace(KEY_LINE, () => line) : `${base.trimEnd()}\n${line}\n`;
  return { text, result: current === null ? "created" : "added" };
}
