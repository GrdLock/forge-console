/** The browser dev page: `pnpm play` from the repo root. Kept in dev/ so Vitest ignores it. */
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  // Havok ships its own wasm next to its JS; pre-bundling would separate them.
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  server: { port: 5173, strictPort: true },
});
