/** Where updates come from, and what the updates screen is told. */
import type { UpdateControl } from "./record.ts";

export type UpdateSourceId = "card" | "home";

export interface UpdateOffer {
  /** Stable for one file of one source: a download that was cut off carries on under it. */
  readonly key: string;
  /** The source's own name for the file. */
  readonly ref: string;
  readonly name: string;
  readonly size: number;
  /** Checked after the download when the source says it. The signature is checked whatever it says. */
  readonly sha256?: string;
}

/**
 * A place update bundles are fetched from, a piece at a time: the card, the home PC, and later
 * an update server. Nothing a source says is trusted; root checks the bundle itself.
 */
export interface UpdateSource {
  readonly id: UpdateSourceId;
  /** Empty when there is nothing there, or the place isn't there at all. */
  find(): Promise<readonly UpdateOffer[]>;
  read(offer: UpdateOffer, at: number, length: number): Promise<Uint8Array>;
  done?(offer: UpdateOffer, ok: boolean): Promise<void>;
}

/** What a host gives the shell for updating (the adult session only). */
export interface UpdateHost {
  /** The adult's folder the download is kept in. */
  readonly dir: string;
  /** The microSD card's folder when a card is in. */
  readonly card?: () => Promise<string | undefined>;
  /** For the default in-process guard (PC hosts and tests); the OS image's guard has its own. */
  readonly control?: UpdateControl;
}

export interface UpdateView {
  /** The version running now. */
  readonly current: string;
  readonly stage:
    | "idle"
    | "found"
    | "downloading"
    | "downloaded"
    | "installing"
    | "ready"
    | "restarting"
    | "updated"
    | "rolled-back"
    | "refused";
  readonly offers: readonly {
    readonly key: string;
    readonly name: string;
    readonly size: number;
    readonly source: UpdateSourceId;
  }[];
  /** Check was pressed and found nothing. */
  readonly nothing?: boolean;
  readonly progress?: { readonly done: number; readonly total: number };
  /** Why the download is waiting. */
  readonly paused?: string;
  /** Why the download stopped. */
  readonly problem?: string;
  readonly to?: string;
  readonly notes?: string;
  /** The record an OK is for. */
  readonly id?: string;
  /** Why it was refused, in plain words. */
  readonly reason?: string;
  /** Why install or restart can't be pressed now. */
  readonly blocked?: string;
  /** A game is being made: it carries on after the restart. */
  readonly building?: boolean;
}
