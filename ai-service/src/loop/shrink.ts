/**
 * Keeps a conversation inside a small model's context (session 19): a local model on a home PC
 * has 32k tokens, and a build task's history grows with every file it reads and writes. Before a
 * turn that would not fit, older tool results and older calls' arguments are cut to a line, then
 * the oldest call-and-result pairs are dropped. The task's first message and the latest turns are
 * never touched, so the model always has its task and what just happened.
 */
import type { ChatMessage, ChatTool } from "../providers/types.ts";

/** Characters a token, kept low so the estimate errs on the large side (JSON runs about 3.2). */
const CHARS_PER_TOKEN = 3;
/** The latest messages kept whole. */
const KEEP_LAST = 4;
const CUT_RESULT = 240;

export const estimateTokens = (chars: number): number => Math.ceil(chars / CHARS_PER_TOKEN);

function sizeOf(m: ChatMessage): number {
  switch (m.role) {
    case "user":
      return m.text.length + (m.images?.length ?? 0) * 3000;
    case "assistant":
      return (
        m.text.length +
        m.toolCalls.reduce(
          (n, c) => n + JSON.stringify(c.input ?? {}).length + c.name.length + 20,
          0,
        )
      );
    case "tool":
      return m.results.reduce((n, r) => n + r.content.length + 20, 0);
  }
}

function cut(m: ChatMessage): ChatMessage {
  switch (m.role) {
    case "user":
      return m;
    case "assistant":
      return {
        role: "assistant",
        text: m.text.length > CUT_RESULT ? `${m.text.slice(0, CUT_RESULT)}…` : m.text,
        toolCalls: m.toolCalls.map((c) =>
          JSON.stringify(c.input ?? {}).length > CUT_RESULT
            ? { ...c, input: { note: "(this older call's arguments were cut to save room)" } }
            : c,
        ),
      };
    case "tool":
      return {
        role: "tool",
        results: m.results.map((r) =>
          r.content.length > CUT_RESULT
            ? {
                id: r.id,
                isError: r.isError,
                content: `${r.content.slice(0, CUT_RESULT)}… (the rest of this older result was cut to save room)`,
              }
            : { id: r.id, isError: r.isError, content: r.content },
        ),
      };
  }
}

/**
 * The messages, shortened from the oldest until system, tools and messages fit in `budget`
 * tokens. Returns the same array when they already fit.
 */
export function shrinkToFit(
  system: string,
  tools: readonly ChatTool[],
  messages: readonly ChatMessage[],
  budget: number,
): readonly ChatMessage[] {
  const fixed = system.length + JSON.stringify(tools).length;
  const total = (ms: readonly ChatMessage[]) =>
    estimateTokens(fixed + ms.reduce((n, m) => n + sizeOf(m), 0));
  if (total(messages) <= budget) return messages;
  const out = [...messages];
  const last = out.length - KEEP_LAST;
  // first, older results and arguments to a line each
  for (let i = 1; i < last && total(out) > budget; i++) out[i] = cut(out[i]!);
  // then the oldest assistant turns with their results, in pairs, so every result keeps its call
  let i = 1;
  while (total(out) > budget && i < out.length - KEEP_LAST) {
    if (out[i]!.role === "assistant" && out[i + 1]?.role === "tool") out.splice(i, 2);
    else i++;
  }
  return out;
}
