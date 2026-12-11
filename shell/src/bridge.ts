/**
 * What the host app (the simulator today, the device app later) gives the launcher besides the
 * typed IPC: device status, buttons, speech to text and the game window. Browser-safe types only.
 * The launcher works without any of it (the browser dev page has no bridge).
 */
import type { BatteryStatus, DeviceButton, ThermalStatus, WifiStatus } from "@forge/platform";

export interface DeviceNotice {
  readonly id: string;
  readonly text: string;
}

export interface DeviceStatus {
  readonly battery: BatteryStatus;
  readonly thermal: ThermalStatus;
  readonly wifi: WifiStatus;
  readonly notices: readonly DeviceNotice[];
}

export type SpeechOutcome =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: "too-short" | "nothing-heard" | "failed" };

export type GameClosedReason = "quit" | "stopped" | "crashed" | "error";

export interface GameClosed {
  readonly playId: string;
  readonly reason: GameClosedReason;
}

export type DeviceInput =
  | { readonly type: "button"; readonly button: DeviceButton; readonly pressed: boolean }
  | { readonly type: "stick"; readonly stick: { readonly x: number; readonly y: number } };

export interface HostBridge {
  /** The typed request channel to shell main. */
  ipc(request: { type: string }): Promise<unknown>;
  /** Turns 16 kHz mono float PCM into text on this machine. */
  transcribe(pcm: Float32Array): Promise<SpeechOutcome>;
  status(): Promise<DeviceStatus>;
  onStatus(listener: (status: DeviceStatus) => void): void;
  /** Buttons pressed on the host's own controls (on-screen buttons, a gamepad it reads). */
  onDeviceInput(listener: (event: DeviceInput) => void): void;
  retro: {
    /** Starts RetroArch for a play the shell issued with `retro.play`. */
    open(playId: string): Promise<boolean>;
  };
  game: {
    /** Opens the game window over the screen. */
    open(playId: string): Promise<boolean>;
    /** Closes the game window, or RetroArch if that is what is running. */
    close(): Promise<void>;
    /** A game window or RetroArch closed. */
    onClosed(listener: (closed: GameClosed) => void): void;
  };
}
