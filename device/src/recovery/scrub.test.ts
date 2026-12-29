/**
 * The saved logs of a failed start are scrubbed before they are written (rule 5 of session 22's
 * review): a log with made-up keys, tokens, a PIN and a recovery code in it comes out with none of
 * them, through the rules recovery reads and through the real `sed -E` that `boot-failed` runs.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseScrubRules, scrubLine } from "./scrub.ts";

const RULES_FILE = new URL(
  "../../../os/board/forge/rootfs-overlay/usr/share/forge/scrub-log.sed",
  import.meta.url,
);
const text = readFileSync(RULES_FILE, "utf8");
const rules = parseScrubRules(text);

// made up for this test: none of them is or was a real key
const SECRETS = [
  "sk-ant-api03-FAKEfakeFAKEfake0123456789abcdefXYZ",
  "sk-proj-0000fake1111fake2222fake",
  "xai-FAKE0123456789fakeFAKE",
  "ghp_FAKEfake0123456789FAKEfake01",
  "eyJhbGciOiJIUzI1NiJ9fakefakefakefakefake",
  "0123456789abcdef0123456789abcdef01234567",
  "8417",
  "4821 9930 1175 6402",
  "hunter2-fake",
];

const LOG = [
  "why: timeout",
  "forge-ai: calling provider with key sk-ant-api03-FAKEfakeFAKEfake0123456789abcdefXYZ",
  'forge-ai: {"apiKey":"sk-proj-0000fake1111fake2222fake","model":"x"}',
  "forge-ai: xai-FAKE0123456789fakeFAKE refused",
  "forge-shell: token=ghp_FAKEfake0123456789FAKEfake01 &next=1",
  "forge-ai: Authorization: Bearer eyJhbGciOiJIUzI1NiJ9fakefakefakefakefake",
  "forge-guard: secret: 0123456789abcdef0123456789abcdef01234567",
  "forge-guard: pin=8417 tried",
  "forge-guard: recovery code 4821 9930 1175 6402",
  "forge-shell: password: hunter2-fake",
  "forge-shell: Started the launcher in 812 ms",
];

describe("scrubbing the boot log (rule 5)", () => {
  it("reads every rule in the file", () => {
    const lines = text.split("\n").filter((l) => l.trim().startsWith("s#"));
    expect(rules.length).toBe(lines.length);
    expect(rules.length).toBeGreaterThanOrEqual(5);
  });

  it("takes out every made-up key, token, PIN and code", () => {
    const out = LOG.map((l) => scrubLine(rules, l)).join("\n");
    for (const secret of SECRETS) expect(out, secret).not.toContain(secret);
    // and keeps what helps to see why the start failed
    expect(out).toContain("why: timeout");
    expect(out).toContain("Started the launcher in 812 ms");
    expect(out).toContain("[removed]");
  });

  const sed = spawnSync("sed", ["--version"], { encoding: "utf8" });
  it.skipIf(sed.status !== 0)("gives the same through sed -E, as boot-failed runs it", () => {
    const piped = spawnSync(
      "sed",
      ["-E", "-f", RULES_FILE.pathname.replace(/^\/([A-Za-z]:)/, "$1")],
      {
        input: LOG.join("\n") + "\n",
        encoding: "utf8",
      },
    );
    expect(piped.status, piped.stderr).toBe(0);
    for (const secret of SECRETS) expect(piped.stdout, secret).not.toContain(secret);
    expect(piped.stdout.trimEnd()).toBe(LOG.map((l) => scrubLine(rules, l)).join("\n"));
  });
});
