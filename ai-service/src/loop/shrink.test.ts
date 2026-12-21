import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../providers/types.ts";
import { estimateTokens, shrinkToFit } from "./shrink.ts";

const big = (n: number) => "x".repeat(n);
const turn = (i: number, size: number): ChatMessage[] => [
  {
    role: "assistant",
    text: "",
    toolCalls: [{ id: `c${i}`, name: "write_data", input: { json: big(size) } }],
  },
  { role: "tool", results: [{ id: `c${i}`, isError: false, content: big(size) }] },
];
const chars = (ms: readonly ChatMessage[]) => JSON.stringify(ms).length;

describe("keeping a local model's conversation in its context (session 19)", () => {
  const task: ChatMessage = { role: "user", text: `Make level 1. ${big(3000)}` };
  const long = [task, ...[1, 2, 3, 4, 5, 6].flatMap((i) => turn(i, 6000))];

  it("leaves a conversation that fits alone", () => {
    expect(shrinkToFit("sys", [], long, 1_000_000)).toBe(long);
  });

  it("cuts older results and arguments first, keeping the task and the latest turns whole", () => {
    const fit = shrinkToFit("sys", [], long, estimateTokens(30000));
    expect(fit[0]).toBe(task);
    expect(fit.slice(-4)).toEqual(long.slice(-4));
    expect(chars(fit)).toBeLessThan(chars(long));
    const older = fit[2] as Extract<ChatMessage, { role: "tool" }>;
    expect(older.results[0]!.content).toMatch(/cut to save room/);
    expect(older.results[0]!.id).toBe("c1");
  });

  it("then drops the oldest call-and-result pairs together, so every result keeps its call", () => {
    const fit = shrinkToFit("sys", [], long, estimateTokens(25000));
    expect(fit.length).toBeLessThan(long.length);
    expect(fit[0]).toBe(task);
    for (let i = 1; i < fit.length; i++)
      if (fit[i]!.role === "tool") expect(fit[i - 1]!.role).toBe("assistant");
    expect(fit.slice(-4)).toEqual(long.slice(-4));
  });
});
