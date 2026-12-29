/**
 * A stand-in recovery helper for the dev page and its screenshots (session 22): never built into
 * the device app. `?why=failed|buttons|reset&data=ok|damaged&pin=set|none&card=0|1&job=reinstall|reset`
 * picks the state; the PIN is 1234 and the code 1111 2222 3333 4444 (made up for the page).
 */
import type { RecoveryResponse, RecoveryView } from "../src/recovery/protocol.ts";

const PIN = "1234";
const CODE = "1111222233334444";

export function standIn(search: string) {
  const q = new URLSearchParams(search);
  const pinSet = q.get("pin") !== "none";
  let view: RecoveryView = {
    why: (q.get("why") as RecoveryView["why"] | null) ?? "failed",
    recoveryVersion: "1.0.0",
    slots: [
      { name: "A", version: "1.3.0", status: "bad" },
      { name: "B", version: "1.2.0", status: "bad" },
    ],
    data: q.get("data") === "damaged" ? "damaged" : "ok",
    pin: q.get("data") === "damaged" ? "corrupt" : pinSet ? "set" : "none",
    pinLockedSeconds: 0,
    code: pinSet ? "set" : "none",
    codeLockedSeconds: 0,
    lowBattery: q.get("battery") === "low",
  };
  let wrong = 0;
  const ok = (data: unknown): RecoveryResponse => ({ ok: true, data });
  const no = (code: string, message: string): RecoveryResponse => ({ ok: false, code, message });

  function run(kind: "reinstall" | "reset", fail?: boolean): void {
    view = {
      ...view,
      job: {
        kind,
        phase: "running",
        progress: 0,
        step: kind === "reset" ? "Erasing" : "Writing the system",
      },
    };
    if (q.get("freeze") === "1")
      return void (view = { ...view, job: { ...view.job!, progress: 46 } });
    let p = 0;
    const tick = () => {
      p += 10;
      if (p < 100) {
        view = { ...view, job: { ...view.job!, progress: p } };
        setTimeout(tick, 200);
      } else if (fail)
        view = { ...view, job: { ...view.job!, phase: "failed", refusal: "unsigned" } };
      else
        view = {
          ...view,
          job: {
            ...view.job!,
            phase: "done",
            progress: 100,
            ...(kind === "reset" ? { erase: "zero-fill" as const } : { version: "1.3.1" }),
          },
        };
    };
    setTimeout(tick, 200);
  }

  function proved(r: Record<string, unknown>, what: string): RecoveryResponse | undefined {
    if (view.data === "damaged" || view.pin === "none")
      return what === "reset" && r.held !== true ? no("invalid", "Hold A to erase.") : undefined;
    if (r.pin === PIN || (what === "reset" && r.code === CODE)) return undefined;
    wrong++;
    if (wrong >= 5) view = { ...view, pinLockedSeconds: 30 };
    return no("pin", "That PIN isn't right.");
  }

  if (q.get("job")) run(q.get("job") as "reinstall" | "reset");

  return {
    async ask(r: Record<string, unknown>): Promise<RecoveryResponse> {
      switch (r.type) {
        case "state":
          return ok(view);
        case "try-again":
        case "restart":
          return ok({});
        case "bundles":
          return q.get("card") === "0"
            ? ok({ bundles: [], card: false })
            : ok({
                bundles: [
                  { name: "forge-1.3.1-x86_64.raucb", size: 318 * 1048576 },
                  { name: "forge-0.9.0-x86_64.raucb", size: 301 * 1048576 },
                ],
                card: true,
              });
        case "reinstall":
          return (
            proved(r, "reinstall") ?? (run("reinstall", String(r.name).includes("0.9")), ok(view))
          );
        case "reset":
          return proved(r, "reset") ?? (run("reset"), ok(view));
        case "log":
          return (
            proved(r, "log") ??
            ok({
              logs: [
                {
                  name: "20261229-091402.log",
                  lines: [
                    "why: the launcher did not answer",
                    "forge-guard: listening",
                    "forge-ai: key [removed]",
                    "forge-shell: Error: cannot open /opt/forge/app/launcher-main.mjs",
                  ],
                },
              ],
            })
          );
        case "pin.new":
          if (r.code !== CODE) return no("pin", "That code isn't right.");
          return ok(view);
      }
      return no("forbidden", "Not allowed.");
    },
  };
}
