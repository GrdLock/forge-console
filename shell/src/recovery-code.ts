/**
 * The recovery code (session 22): 16 digits an adult writes down when they set the PIN. It works
 * only in recovery, where it lets an adult who forgot the PIN set a new one (keeping everything)
 * or erase the console. A kid can hold the recovery buttons as well as anyone; the code is what a
 * kid doesn't have.
 *
 * It is a secret like the PIN: kept only as a salted PBKDF2 hash, with its own lock of wrong tries
 * that survives a restart (the PIN service's), shown once in the answer to the request that made
 * it, and never logged.
 */
import type { Clock, KeyValueStore } from "@forge/platform";
import { type PinService, createPinService } from "./pin.ts";

/** Where the code's record lives, beside the adult PIN in the guard's store. */
export const RECOVERY_CODE_KEY = "recoverycode";
export const RECOVERY_CODE_DIGITS = 16;
const PATTERN = /^\d{16}$/;

export const isRecoveryCode = (v: unknown): v is string => typeof v === "string" && PATTERN.test(v);

/** A new code: 16 digits from the system's random source, each digit equally likely. */
export function makeRecoveryCode(
  random: (n: Uint8Array<ArrayBuffer>) => Uint8Array = (n) => crypto.getRandomValues(n),
): string {
  let code = "";
  while (code.length < RECOVERY_CODE_DIGITS) {
    for (const b of random(new Uint8Array(32))) {
      // 250 is the largest multiple of 10 below 256: no digit comes up more often than another
      if (b < 250 && code.length < RECOVERY_CODE_DIGITS) code += String(b % 10);
    }
  }
  return code;
}

/** For the screen that shows it once: "1234 5678 9012 3456". */
export const groupCode = (code: string) => code.replace(/(\d{4})(?=\d)/g, "$1 ");

/** Digits only, from whatever was typed ("1234 5678-..."). */
export const cleanCode = (typed: unknown) =>
  typeof typed === "string" ? typed.replace(/[\s-]/g, "") : "";

export interface RecoveryCodes {
  /** The code's record: "none", "set", or "corrupt" (then it can't be checked). */
  readonly service: PinService;
  /** Makes a new code, replacing any old one, and returns it. Only the caller ever sees it. */
  make(): Promise<string>;
}

export function createRecoveryCodes(
  store: KeyValueStore,
  clock: Clock,
  iterations?: number,
): RecoveryCodes {
  const service = createPinService(store, clock, iterations, {
    key: RECOVERY_CODE_KEY,
    pattern: PATTERN,
  });
  return {
    service,
    async make() {
      const code = makeRecoveryCode();
      await service.clear();
      await service.set(code);
      return code;
    },
  };
}
