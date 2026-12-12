/**
 * `pnpm play`: starts both game pages. Babylon (recipes) on http://localhost:5173 and PixiJS
 * (game packages) on http://localhost:5176. Ctrl+C stops both.
 */
import { spawn } from "node:child_process";

const pages = [
  { name: "3d", filter: "@forge/adapter-babylon" },
  { name: "2d", filter: "@forge/adapter-pixi" },
];
const children = pages.map(({ name, filter }) => {
  const child = spawn("pnpm", ["--filter", filter, "dev"], { stdio: "inherit", shell: true });
  child.on("exit", (code) => {
    console.log(`play: the ${name} page stopped (${code ?? "signal"})`);
    for (const c of children) c.kill();
    process.exit(code ?? 0);
  });
  return child;
});
console.log("play: recipes at http://localhost:5173, 2D games at http://localhost:5176");
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    for (const c of children) c.kill();
  });
