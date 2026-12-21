/**
 * Tool-call arguments as a small local model writes them (session 19): strict JSON first, then the
 * usual slips mended (a fenced block, trailing commas, text around the object, Python's literals).
 * What still doesn't parse is left for the tool loop to send back as an error the model can fix.
 */
export function lenientJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const tries = [text, mend(text)];
  for (const t of tries) {
    try {
      return { ok: true, value: JSON.parse(t || "{}") };
    } catch {
      // try the next form
    }
  }
  return { ok: false };
}

function mend(text: string): string {
  let t = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  if (fenced) t = fenced[1]!;
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start >= 0 && end > start) t = t.slice(start, end + 1);
  return outsideStrings(t, (s) =>
    s
      .replace(/,(\s*[}\]])/g, "$1")
      .replace(/\bTrue\b/g, "true")
      .replace(/\bFalse\b/g, "false")
      .replace(/\bNone\b/g, "null"),
  );
}

/** Applies `fix` to the parts of `text` that are not inside double-quoted strings. */
function outsideStrings(text: string, fix: (s: string) => string): string {
  const parts: string[] = [];
  let i = 0;
  let from = 0;
  while (i < text.length) {
    if (text[i] === '"') {
      parts.push(fix(text.slice(from, i)));
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      parts.push(text.slice(i, j + 1));
      i = from = j + 1;
    } else i++;
  }
  parts.push(fix(text.slice(from)));
  return parts.join("");
}

/** The marker a provider puts in a call's input when its arguments could not be read. */
export const INVALID_JSON = "INVALID_JSON";
