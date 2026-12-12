/**
 * Starts the 2D game page (adapters/pixi/dev) on a port of its own for a script, so the script
 * always runs today's code, even when someone's `pnpm play:2d` from earlier holds port 5176.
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

export async function open2dPage(
  port = Number(process.env.FORGE_2D_PORT ?? 5186),
): Promise<Page2d> {
  const url = `http://localhost:${port}`;
  if (await up(url)) throw new Error(`port ${port} is already in use; set FORGE_2D_PORT`);
  const child: ChildProcess = spawn(
    "pnpm",
    [
      "--filter",
      "@forge/adapter-pixi",
      "exec",
      "vite",
      "--config",
      "dev/vite.config.ts",
      "--port",
      String(port),
      // vite refuses a second server for the project; this one is ours, on its own port
      "--bypass-lock",
    ],
    { stdio: "ignore", shell: true },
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
    throw new Error("the 2D page did not start");
  }
  return { url, close };
}
