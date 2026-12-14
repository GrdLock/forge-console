/**
 * Starts the 2D game page (adapters/pixi/dev) or the 3D one (adapters/babylon/dev) on a port of
 * its own for a script, so the script always runs today's code, even when someone's `pnpm play`
 * from earlier holds port 5176 or 5173.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";

export interface Page2d {
  readonly url: string;
  close(): void;
}

async function up(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

export const open2dPage = (port = Number(process.env.FORGE_2D_PORT ?? 5186)): Promise<Page2d> =>
  openDevPage("@forge/adapter-pixi", port, "2D");

/** The 3D game page (adapters/babylon/dev), on a port of its own (`FORGE_3D_PORT`, default 5187). */
export const open3dPage = (port = Number(process.env.FORGE_3D_PORT ?? 5187)): Promise<Page2d> =>
  openDevPage("@forge/adapter-babylon", port, "3D");

/**
 * A dev page with another Vite config (an absolute path), e.g. scripts/shots/' configs that add
 * made games to a dev page without touching it. `env` goes to the server.
 */
export const openPageWith = (
  pkg: "@forge/adapter-pixi" | "@forge/adapter-babylon",
  config: string,
  port: number,
  env: Record<string, string> = {},
): Promise<Page2d> => openDevPage(pkg, port, pkg, config, env);

async function openDevPage(
  pkg: string,
  port: number,
  label: string,
  config = "dev/vite.config.ts",
  env: Record<string, string> = {},
): Promise<Page2d> {
  const url = `http://localhost:${port}`;
  if (await up(url)) throw new Error(`port ${port} is already in use; set FORGE_2D_PORT`);
  const child: ChildProcess = spawn(
    "pnpm",
    [
      "--filter",
      pkg,
      "exec",
      "vite",
      "--config",
      config,
      "--port",
      String(port),
      // vite refuses a second server for the project; this one is ours, on its own port
      "--bypass-lock",
    ],
    { stdio: "ignore", shell: true, env: { ...process.env, ...env } },
  );
  for (let i = 0; i < 90 && !(await up(url)); i++) await new Promise((r) => setTimeout(r, 1000));
  const close = () => {
    // with a shell in between, killing the child alone would leave the server running
    if (process.platform === "win32" && child.pid)
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
  };
  if (!(await up(url))) {
    close();
    throw new Error(`the ${label} page did not start`);
  }
  return { url, close };
}
