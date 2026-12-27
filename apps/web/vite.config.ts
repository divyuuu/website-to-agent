import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = `http://localhost:${process.env.API_PORT ?? "3000"}`;
const apiRoutes = ["/me", "/mcp-check", "/connections", "/workflows", "/executions", "/inspections", "/mcp-keys", "/audit-events", "/metrics"];

export default defineConfig(({ command }) => {
  // A NODE_ENV from the shell or CI (for example "test") would otherwise ship React's development build.
  if (command === "build") process.env.NODE_ENV = "production";
  return {
    base: "/app/",
    plugins: [react(), tailwindcss()],
    build: { target: "es2022", sourcemap: false },
    // `pnpm web:dev`: hot reload on :5173 with API calls passed to the running API.
    server: { port: 5173, strictPort: true, proxy: Object.fromEntries(apiRoutes.map((route) => [route, api])) },
  };
});
