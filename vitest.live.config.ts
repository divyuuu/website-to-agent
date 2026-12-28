import { defineConfig } from "vitest/config";

/** `pnpm test:live`: a few real page loads on the public practice site. Never part of `pnpm test` or CI. */
export default defineConfig({ test: { environment: "node", include: ["packages/**/*.live.ts"], testTimeout: 60_000, maxWorkers: 1 } });
