/**
 * The talk button in the launcher: hold it, speak, let go. The PC mic is recorded here (16 kHz
 * mono) and handed to the host, which turns it into text on this machine. Nothing is saved.
 */
import type { HostBridge, SpeechOutcome } from "../src/bridge.ts";

const SAMPLE_RATE = 16000;

export interface Voice {
  /** Start listening (talk button pressed). No effect if already listening. */
  press(): void;
  /** Stop and transcribe (talk button released). */
  release(): void;
  readonly listening: boolean;
}

export interface VoiceHooks {
  onState(state: "listening" | "thinking" | "idle", detail?: string): void;
  onText(text: string): void;
  onFailure(reason: Extract<SpeechOutcome, { ok: false }>["reason"] | "no-mic"): void;
}

export function createVoice(bridge: HostBridge, hooks: VoiceHooks): Voice {
  let session: { stop(): Promise<Float32Array> } | undefined;
  let starting = false;
  let wantStop = false;

  async function begin(): Promise<void> {
    starting = true;
    wantStop = false;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      starting = false;
      hooks.onState("idle");
      hooks.onFailure("no-mic");
      return;
    }
    const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
    const source = ctx.createMediaStreamSource(stream);
    // ScriptProcessor is deprecated but needs no extra worker file and works in Electron.
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    node.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    source.connect(node);
    node.connect(ctx.destination);
    session = {
      async stop() {
        node.disconnect();
        source.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        await ctx.close();
        const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
        let at = 0;
        for (const c of chunks) {
          out.set(c, at);
          at += c.length;
        }
        return out;
      },
    };
    starting = false;
    hooks.onState("listening");
    if (wantStop) void finish();
  }

  async function finish(): Promise<void> {
    const s = session;
    session = undefined;
    if (!s) return;
    hooks.onState("thinking");
    try {
      const result = await bridge.transcribe(await s.stop());
      hooks.onState("idle");
      if (result.ok) hooks.onText(result.text);
      else hooks.onFailure(result.reason);
    } catch {
      hooks.onState("idle");
      hooks.onFailure("failed");
    }
  }

  return {
    press() {
      if (session || starting) return;
      void begin();
    },
    release() {
      if (session) void finish();
      else if (starting) wantStop = true;
    },
    get listening() {
      return Boolean(session) || starting;
    },
  };
}

/** "Yes, build it" style answers to a plan. */
export function isYes(text: string): boolean {
  return /^\s*(yes|yeah|yep|yup|ok|okay|sure|build it|do it|go|go ahead|looks good|sounds good|that'?s good|perfect|great)\b/i.test(
    text,
  );
}
