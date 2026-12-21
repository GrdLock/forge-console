/**
 * The helper's side of pairing, as a small state machine with no network of its own: the helper's
 * server hands it the parsed requests. A pairing window lasts 10 minutes and shows one code. The
 * code is spent by a pairing, and replaced after any wrong confirm or three hellos that never
 * confirmed, so a relayed proof can't be guessed at offline in time to matter.
 */
import { randomBytes } from "node:crypto";
import type { ConfirmAnswer, ConfirmRequest, HelloAnswer, HelloRequest } from "./api.ts";
import { newCode } from "./code.ts";
import { PAIR_ROUNDS, deviceConfirm, helperProof, pairKey, sameMac, tokenHash } from "./pairing.ts";

export const PAIR_WINDOW_MS = 10 * 60 * 1000;
const MAX_OPEN_HELLOS = 3;

export interface PairedDevice {
  readonly id: string;
  readonly name: string;
  readonly tokenHash: string;
  readonly pairedAt: number;
}

export interface PairingWindow {
  /** The code to show, or null when the window is shut. */
  code(): string | null;
  open(): string;
  close(): void;
  /** Seconds left, 0 when shut. */
  secondsLeft(): number;
  hello(req: HelloRequest): Promise<HelloAnswer | null>;
  /** The new device and its token (the token is shown to nobody and kept only as a hash). */
  confirm(req: ConfirmRequest): Promise<{ answer: ConfirmAnswer; device: PairedDevice } | null>;
}

export function pairingWindow(options: {
  readonly helperId: string;
  readonly helperName: () => string;
  readonly fingerprint: string;
  readonly now?: () => number;
  readonly rounds?: number;
  readonly onChange?: () => void;
}): PairingWindow {
  const now = options.now ?? Date.now;
  let code: string | null = null;
  let until = 0;
  const open = new Map<
    string,
    { deviceNonce: string; helperNonce: string; deviceName: string; key: Buffer }
  >();

  const live = () => code !== null && now() < until;
  const rotate = () => {
    code = newCode();
    open.clear();
    options.onChange?.();
  };

  return {
    code: () => (live() ? code : null),
    open() {
      until = now() + PAIR_WINDOW_MS;
      rotate();
      return code!;
    },
    close() {
      code = null;
      until = 0;
      open.clear();
      options.onChange?.();
    },
    secondsLeft: () => (live() ? Math.ceil((until - now()) / 1000) : 0),
    async hello(req) {
      if (!live()) return null;
      if (open.size >= MAX_OPEN_HELLOS) rotate();
      const helperNonce = randomBytes(32).toString("hex");
      const pairing = randomBytes(16).toString("hex");
      const t = {
        deviceNonce: req.deviceNonce,
        helperNonce,
        helperId: options.helperId,
        fingerprint: options.fingerprint,
      };
      const key = await pairKey(code!, t, options.rounds ?? PAIR_ROUNDS);
      open.set(pairing, {
        deviceNonce: req.deviceNonce,
        helperNonce,
        deviceName: req.deviceName,
        key,
      });
      return {
        pairing,
        helperNonce,
        helperId: options.helperId,
        helperName: options.helperName(),
        fingerprint: options.fingerprint,
        proof: helperProof(key, t),
      };
    },
    async confirm(req) {
      if (!live()) return null;
      const o = open.get(req.pairing);
      if (!o) return null;
      const t = {
        deviceNonce: o.deviceNonce,
        helperNonce: o.helperNonce,
        helperId: options.helperId,
        fingerprint: options.fingerprint,
      };
      if (!sameMac(req.confirm, deviceConfirm(o.key, t))) {
        rotate(); // a wrong code: this one is dead
        return null;
      }
      const token = randomBytes(32).toString("hex");
      // spent: the window shuts with the pairing
      code = null;
      until = 0;
      open.clear();
      options.onChange?.();
      return {
        answer: { token },
        device: {
          id: randomBytes(8).toString("hex"),
          name: o.deviceName,
          tokenHash: tokenHash(token),
          pairedAt: now(),
        },
      };
    },
  };
}
