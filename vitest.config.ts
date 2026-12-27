import { defineConfig } from "vitest/config";

export default defineConfig({
  // Component tests (*.test.tsx) pick jsdom with a `@vitest-environment` comment.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts", "apps/**/*.test.tsx"],
  },
});
