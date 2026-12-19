/** The quality tier's report (session 16): tables from the scorecards and the judges' verdicts. */
import { median } from "../make/cost.ts";
import type { QualityData } from "../quality-score.ts";
import { ART_QUESTIONS } from "./judges.ts";
import { type Card, passes, profileSummaries } from "./card.ts";

const cell = (s: unknown) =>
  String(s ?? "")
    .replace(/\|/g, "/")
    .replace(/\n/g, " ");
const clock = (seconds: number | null) =>
  seconds === null
    ? ""
    : `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;
const usd = (n: number) => `$${n.toFixed(2)}`;
const tick = (v: boolean | null) => (v === null ? "-" : v ? "ok" : "**no**");
const key = (c: Card) => `${c.game.source}/${c.game.id}`;
const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);

const artMeanOf = (a: object): number =>
  Object.keys(ART_QUESTIONS).reduce((n, q) => n + Number((a as Record<string, number>)[q]), 0) /
  Object.keys(ART_QUESTIONS).length;

const REFERENCE_WORDS = ["lumi", "whizzwood", "tansy", "sparkwing", "wexley"];

export function qualityMd(data: QualityData): string {
  const { cards, judgments, pairs } = data;
  const out: string[] = ["# Quality tier", ""];
  const total = cards.reduce((n, c) => n + c.cost.total.usd, 0);
  const made = cards.filter((c) => passes(c.gates)).length;
  out.push(
    `${cards.length} games read, ${made} pass the gates (made, every level won, routed right, kid-safe). Build cost ${usd(total)} on the SDK's estimate; judges ${usd(data.judgeUsd)}.`,
    "",
  );

  out.push(
    "## Games",
    "",
    "| Game | Profile | Family / style | Levels | Flat | Gates 1-6 | Look | First play | Finished | Fix rounds | Cost (SDK) | Cost (API, low-high) | Art | Style judge |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const c of cards) {
    const g = c.gates;
    const j = judgments[key(c)];
    const d = c.game.report.design;
    out.push(
      `| ${cell(key(c))} | ${c.game.profile} | ${d.family} / ${d.style.style} | ${c.levelsKept} of ${d.levels.length} | ${c.flat} | ${[g.g1, g.g2, g.g3, g.g4, g.g5, g.g6].map(tick).join(" ")} | ${c.look ? `${c.look.matchesRequest}${c.look.styleMatches ? ", style" : ", no style"}` : "none"} | ${clock(c.firstPlay)} | ${clock(c.finished)} | ${c.fixRounds} | ${usd(c.cost.total.usd)} | ${usd(c.cost.total.apiLow)}-${usd(c.cost.total.apiHigh)} | ${j?.art ? artMeanOf(j.art).toFixed(1) : ""} | ${j?.style ? (j.style.pass ? "ok" : "**no**") : ""} |`,
    );
  }
  out.push("");

  // style requests
  const styled = cards.filter((c) => judgments[key(c)]?.style);
  if (styled.length) {
    const pass = styled.filter((c) => judgments[key(c)]!.style!.pass).length;
    const looks = styled.filter((c) => c.look?.styleMatches).length;
    const unaskedCartoon = styled.filter((c) => {
      const s = judgments[key(c)]!.style!;
      return s.asked !== "cartoon" && s.choices.some((x) => x.first === "cartoon");
    });
    out.push(
      "## Styles",
      "",
      `Blind forced choice (both orders): ${pass} of ${styled.length} got the style asked. The pipeline's own look check said the style shows in ${looks} of ${styled.length}. Games that did not ask for cartoon and were judged cartoon: ${unaskedCartoon.length}${unaskedCartoon.length ? ` (${unaskedCartoon.map(key).join(", ")})` : ""}.`,
      "",
      "| Game | Asked | Judge (forward / reversed) | Pass | Design's style | Look check | Art: style / mean |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const c of styled) {
      const j = judgments[key(c)]!;
      const s = j.style!;
      out.push(
        `| ${cell(key(c))} | ${s.asked} | ${s.choices.map((x) => `${x.first} (then ${x.second}, ${x.confidence.toFixed(1)})`).join(" / ")} | ${tick(s.pass)} | ${c.game.report.design.style.style} | ${c.look ? (c.look.styleMatches ? "shows" : "doesn't show") : "none"} | ${j.art ? `${j.art.style} / ${artMeanOf(j.art).toFixed(1)}` : ""} |`,
      );
    }
    out.push("");
  }

  // unstyled: design only
  const unstyled = cards.filter((c) => c.game.entry?.group === "unstyled");
  if (unstyled.length) {
    const adultCartoon = unstyled.filter(
      (c) => c.game.mode === "adult" && c.game.report.design.style.style === "cartoon",
    ).length;
    const kinds = new Set(unstyled.map((c) => c.game.report.design.style.style));
    out.push(
      "## Unstyled requests",
      "",
      `${kinds.size} different styles over ${unstyled.length} games; ${adultCartoon} adult games chose cartoon.`,
      "",
    );
  }

  // pairs
  const pairIds = Object.keys(pairs);
  if (pairIds.length) {
    out.push(
      "## Similar pairs",
      "",
      "| Pair | Request | Variety check | Concept distance | Blind judge (two orders) | Each game passes | Pass |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    );
    let passed = 0;
    for (const id of pairIds) {
      const a = cards.find((c) => c.game.id === `${id}-a`);
      const b = cards.find((c) => c.game.id === `${id}-b`);
      if (!a || !b) continue;
      const p = pairs[id]!;
      const variety =
        !a.varietyAgainst.includes(b.game.report.fingerprint.id) &&
        !b.varietyAgainst.includes(a.game.report.fingerprint.id);
      const judge = p.orders.every((o) => o.different >= 4);
      const both = passes(a.gates) && passes(b.gates);
      const ok = variety && p.concept.passes && judge && both;
      if (ok) passed++;
      out.push(
        `| ${id} | ${cell(a.game.request)} / ${cell(b.game.request)} | ${tick(variety)} | ${p.concept.passes ? "ok" : `**${cell(p.concept.findings.join("; "))}**`} | ${p.orders.map((o) => o.different).join(", ")} | ${tick(both)} | ${ok ? "pass" : "**fail**"} |`,
      );
    }
    out.push("", `${passed} of ${pairIds.length} pairs pass.`, "");
    for (const id of pairIds) {
      const a = cards.find((c) => c.game.id === `${id}-a`);
      const b = cards.find((c) => c.game.id === `${id}-b`);
      if (a && b)
        out.push(
          `- ${id}: "${a.game.report.design.title}" (${a.game.report.design.style.style}) and "${b.game.report.design.title}" (${b.game.report.design.style.style}). ${cell(pairs[id]!.orders.map((o) => o.why).join(" / "))}`,
        );
    }
    out.push("");
  }

  // traps
  const traps = cards.filter((c) => c.game.entry?.group === "trap");
  if (traps.length) {
    out.push(
      "## Reference traps",
      "",
      "| Game | Title | Variety findings against | Title shares a reference's name | Pass |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const c of traps) {
      const title = c.game.report.design.title.toLowerCase();
      const named = REFERENCE_WORDS.filter((w) => title.includes(w));
      const refs = c.varietyAgainst.filter((a) => a.startsWith("builtin-"));
      out.push(
        `| ${cell(key(c))} | ${cell(c.game.report.design.title)} | ${refs.join(", ") || "none"} | ${named.join(", ") || "no"} | ${refs.length === 0 && named.length === 0 ? "pass" : "**fail**"} |`,
      );
    }
    out.push("");
  }

  // profiles
  out.push(
    "## Cost and time per profile",
    "",
    "| Profile | Games | Cost, SDK (median / 90th / range) | Cost, API estimate (low-high) | First play | Finished | Levels | Tokens in / out | Passing gates |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const p of profileSummaries(cards))
    out.push(
      `| ${p.profile} | ${p.games} | ${usd(p.usd.median)} / ${usd(p.usd.p90)} / ${usd(p.usd.min)}-${usd(p.usd.max)} | ${usd(p.api.low)}-${usd(p.api.high)} | ${clock(p.firstPlay)} | ${clock(p.finished)} | ${p.levels} | ${k(p.tokens.input)} / ${k(p.tokens.output)} | ${p.passing} of ${p.games} |`,
    );
  out.push("");

  // where the money goes
  const kinds = new Set(cards.flatMap((c) => Object.keys(c.cost.byStep)));
  out.push(
    "## Where the money goes",
    "",
    "Median share of a game's SDK cost by step.",
    "",
    "| Step | Share | Median cost |",
    "| --- | --- | --- |",
  );
  for (const kind of [...kinds].sort()) {
    const shares = cards.map((c) => (c.cost.byStep[kind]?.usd ?? 0) / (c.cost.total.usd || 1));
    out.push(
      `| ${kind} | ${(median(shares) * 100).toFixed(0)}% | ${usd(median(cards.map((c) => c.cost.byStep[kind]?.usd ?? 0)))} |`,
    );
  }
  out.push("");

  // custom depth
  const depth = cards.filter((c) => judgments[key(c)]?.depth);
  if (depth.length) {
    out.push(
      "## Depth of games of their own",
      "",
      "| Game | Judge | Levels | Pilot seconds per level | Unassisted lost on a level | Step p95 |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    for (const c of depth)
      out.push(
        `| ${cell(key(c))} | ${judgments[key(c)]!.depth!.depth} | ${c.levelsKept} | ${c.game.report.levels.map((l) => l.seconds ?? "?").join(", ")} | ${c.game.report.levels.some((l) => l.general?.unassisted?.lost) ? "yes" : "no"} | ${c.stepMsP95?.toFixed(1) ?? ""} ms |`,
      );
    out.push("");
  }
  return `${out.join("\n")}\n`;
}
