/**
 * The log scrubber's rules (session 22), read from the same file `boot-failed` gives to `sed -E`
 * (`os/board/forge/rootfs-overlay/usr/share/forge/scrub-log.sed`). Recovery applies them again
 * to what it shows, and the tests apply them to a log with a made-up key in it.
 *
 * The file holds only lines `s#pattern#replacement#g` in plain ERE without POSIX classes, which
 * reads the same as a JavaScript pattern.
 */
export interface ScrubRule {
  readonly pattern: RegExp;
  readonly replacement: string;
}

export function parseScrubRules(text: string): ScrubRule[] {
  const rules: ScrubRule[] = [];
  for (const line of text.split("\n")) {
    const m = /^s#(.*)#(.*)#g$/.exec(line.trim());
    if (!m) continue;
    // sed's \1 is JavaScript's $1
    rules.push({ pattern: new RegExp(m[1]!, "g"), replacement: m[2]!.replace(/\\(\d)/g, "$$$1") });
  }
  return rules;
}

export const scrubLine = (rules: readonly ScrubRule[], line: string): string =>
  rules.reduce((out, rule) => out.replace(rule.pattern, rule.replacement), line);
