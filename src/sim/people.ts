import type { Planet } from "./planet";

/** Years run from FIRST_YEAR to LAST_YEAR; per-turn arrays hold one entry every YEARS_PER_TURN. */
export const FIRST_YEAR = -6000, LAST_YEAR = 0, YEARS_PER_TURN = 10;
export const TURNS = (LAST_YEAR - FIRST_YEAR) / YEARS_PER_TURN + 1;
export const turnOf = (year: number) => Math.max(0, Math.min(TURNS - 1, Math.floor((year - FIRST_YEAR) / YEARS_PER_TURN)));

/** How many live in a town in a given year; nobody does before history begins. */
export const peopleIn = ({ population }: { population: ArrayLike<number> }, year: number) => (year < FIRST_YEAR ? 0 : population[turnOf(year)]!);

/** Meanings every language has a root for. Place and personal names are built from these. */
export const CONCEPTS = [
  "river", "ford", "mouth", "lake", "sea", "bay", "island", "hill", "mountain", "pass", "valley", "plain", "forest", "marsh",
  "desert", "spring", "stone", "salt", "gold", "copper", "iron", "field", "grain", "bridge", "harbour", "market", "wall", "fort",
  "town", "house", "temple", "tomb", "road", "king", "people", "god", "sun", "moon", "star", "storm", "winter", "fire", "horse",
  "bull", "wolf", "eagle", "serpent", "fish", "tree", "new", "old", "great", "small", "high", "low", "north", "south", "east",
  "west", "red", "white", "black", "green", "holy", "lost", "victory", "peace",
] as const;
export type Concept = (typeof CONCEPTS)[number];

export interface Tongue {
  id: number;
  name: string;
  /** Tongue it descends from, or -1. */
  parent: number;
  year: number;
  /** Chronicle entry for the split that created it. */
  cause: number;
}

/** A name as it stood from `year` until the next entry. Names wear down, and conquerors replace them. */
export interface NameStage { year: number; text: string; gloss: string; tongue: number; cause: number; form: unknown }

export interface Settlement {
  id: number;
  cell: number;
  /** Exact site as a unit vector; within the cell but nudged onto the riverbank or shore. */
  site: [number, number, number];
  founded: number;
  /** Year it was abandoned, or null if still lived in. */
  ended: number | null;
  names: NameStage[];
  /** Chronicle entry for its founding; the "why?" chain starts here. */
  cause: number;
  river: number;
  coastal: boolean;
  /** Inhabitants at each turn. */
  population: Uint32Array;
  /** Ruling polity at each turn, or -1. */
  polity: Int16Array;
  /** People and faith of the majority at each turn; faith is -1 for the old local gods. */
  people: Int16Array;
  faith: Int16Array;
  /** Years in which walls were raised, sieges broke them, or the town burned. */
  walls: number[];
  burned: number[];
  monuments: { year: number; kind: "temple" | "palace" | "tomb" | "lighthouse" | "academy"; name: string; cause: number }[];
}

export interface Polity {
  id: number;
  name: string;
  founded: number;
  ended: number | null;
  capital: number;
  people: number;
  /** Hue in [0, 360), spread so neighbours contrast. */
  hue: number;
  cause: number;
}

export interface People { id: number; name: string; tongue: number; parent: number; year: number; homeland: number; faith: number; cause: number }
export interface Faith { id: number; name: string; year: number; holySettlement: number; parent: number; cause: number }
export interface Route { a: number; b: number; cells: number[]; kind: "road" | "sea"; opened: number; closed: number | null; cause: number }

export interface History {
  settlements: Settlement[];
  polities: Polity[];
  peoples: People[];
  faiths: Faith[];
  tongues: Tongue[];
  routes: Route[];
  /** Names given to natural features, keyed by river id or by the chronicle id of a range. */
  riverNames: Map<number, NameStage[]>;
  rangeNames: Map<number, NameStage[]>;
}

export interface World extends Planet { history: History }

export function nameAt(stages: readonly NameStage[], year: number): NameStage | undefined {
  return stages.findLast((s) => s.year <= year) ?? stages[0];
}
