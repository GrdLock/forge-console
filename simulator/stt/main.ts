/**
 * Speech to text for the talk button: Whisper (tiny, English) running on this PC through
 * transformers.js. The model downloads once on first use and is then cached by the browser
 * cache of this hidden page, so later runs work offline. Audio never leaves the machine.
 */
import { env, pipeline } from "@huggingface/transformers";

interface SttApi {
  onAudio(fn: (job: { id: number; pcm: Float32Array }) => void): void;
  result(id: number, text: string, error?: string): void;
  progress(message: string): void;
}
const api = (window as unknown as { forgeStt: SttApi }).forgeStt;
env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL = "onnx-community/whisper-tiny.en";
let recognizer: Promise<(audio: Float32Array) => Promise<{ text: string }>> | undefined;

function load() {
  recognizer ??= (async () => {
    api.progress(`loading ${MODEL} (the first time this downloads about 40 MB)`);
    const p = await pipeline("automatic-speech-recognition", MODEL, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (e: { status?: string; progress?: number }) => {
        if (e.status === "progress" && typeof e.progress === "number" && e.progress % 25 < 1) {
          api.progress(`model ${Math.round(e.progress)}%`);
        }
      },
    });
    return (audio: Float32Array) => p(audio) as Promise<{ text: string }>;
  })();
  recognizer.catch(() => (recognizer = undefined));
  return recognizer;
}

api.onAudio(async ({ id, pcm }) => {
  try {
    const run = await load();
    api.result(id, (await run(pcm)).text);
  } catch (e) {
    api.result(id, "", e instanceof Error ? e.message : String(e));
  }
});
void load();
