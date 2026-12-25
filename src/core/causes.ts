export type CauseKind =
  | "origin" | "plate" | "collision" | "rift" | "hotspot" | "range" | "climate" | "river" | "lake" | "coast"
  | "species" | "domestication" | "people" | "language" | "word" | "settlement" | "route" | "polity" | "war"
  | "ruler" | "faith" | "invention" | "plague" | "famine" | "migration" | "ruin" | "monument" | "deposit" | "eruption" | "drought";

export interface Cause {
  id: number;
  kind: CauseKind;
  /** Years relative to the present day of the simulation; deep time is large and negative. */
  year: number;
  title: string;
  text: string;
  /** Grid cell where it happened, or -1 when it has no single place. */
  cell: number;
  because: number[];
}

/** Append-only record of everything that happened. A cause may only cite earlier entries, so "why?" always terminates. */
export class Chronicle {
  readonly all: Cause[] = [];

  record(entry: Omit<Cause, "id">): number {
    const id = this.all.length;
    const bad = entry.because.find((b) => !(b >= 0 && b < id) || this.all[b]!.year > entry.year);
    if (bad !== undefined) throw new Error(`"${entry.title}" cites invalid or later cause ${bad}`);
    if (id > 0 && entry.because.length === 0) throw new Error(`"${entry.title}" has no cause`);
    this.all.push({ ...entry, id });
    return id;
  }

  /** The chain from a thing back to the origin, following each entry's first (principal) cause. */
  why(id: number): Cause[] {
    const chain: Cause[] = [];
    for (let at: number | undefined = id; at !== undefined; at = this.all[at]!.because[0]) chain.push(this.all[at]!);
    return chain;
  }
}
