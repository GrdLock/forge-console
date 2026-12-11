/**
 * Where provider keys come from. In development: the environment (.env, gitignored). On the
 * device: an encrypted store owned by this process (session 5, AI accounts screen). Keys are
 * only ever handed to their own provider; never log or print them.
 */
export interface KeySource {
  anthropic(): string | undefined;
  openai(): string | undefined;
  xai(): string | undefined;
  /** The home PC running Ollama, e.g. http://192.168.1.20:11434. Not a secret. */
  ollamaHost(): string | undefined;
}

const nonEmpty = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export function envKeys(
  env: Readonly<Record<string, string | undefined>> = process.env,
): KeySource {
  return {
    anthropic: () => nonEmpty(env.ANTHROPIC_API_KEY),
    openai: () => nonEmpty(env.OPENAI_API_KEY),
    xai: () => nonEmpty(env.XAI_API_KEY),
    ollamaHost: () => nonEmpty(env.OLLAMA_HOST),
  };
}
