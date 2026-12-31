/**
 * The ordinary shell tests, run again the way the OS image runs the shell: every mode is its own
 * session that reaches the PIN, the adult's records and the keys only through the guard helper,
 * with the access its socket's role allows (see `usePairedShell`). Kid mode must hold in both.
 */
import { usePairedShell } from "./testing.ts";

usePairedShell();
await import("./shell.test.ts");
await import("./retro.test.ts");
await import("./accounts.test.ts");
await import("./import-shell.test.ts");
await import("./updates.test.ts");
await import("./claude-signin.test.ts");
