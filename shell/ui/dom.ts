/** Tiny DOM helpers for the launcher: no framework, plain elements. */

type Child = Node | string | false | null | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Partial<Record<string, string | boolean | ((e: Event) => void)>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false) el.setAttribute(k, v as string);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export function toast(message: string, ok = false): void {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.className = ok ? "ok" : "";
  el.style.display = "block";
  clearTimeout((toast as unknown as { t?: number }).t);
  (toast as unknown as { t?: number }).t = window.setTimeout(
    () => (el.style.display = "none"),
    4000,
  );
}

/** Takes a "working on it" toast away once the thing it announced has happened. */
export function hideToast(): void {
  const el = document.getElementById("toast");
  if (el) el.style.display = "none";
}
