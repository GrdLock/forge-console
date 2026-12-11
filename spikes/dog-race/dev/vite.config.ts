/** The spike's browser page: `pnpm spike:dog-race` from the repo root. */
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  worker: { format: "es" },
  server: { port: 5175, strictPort: true },
});
