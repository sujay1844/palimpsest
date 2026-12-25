import type { Cause, CauseKind } from "../../core/causes";
import { MinHeap } from "../../core/heap";
import type { Rng } from "../../core/rng";
import type { Concept, Faith, History, People, Polity, Route, Settlement, Tongue } from "../people";
import { FIRST_YEAR, TURNS, turnOf } from "../people";
import type { Planet } from "../planet";
import type { Feature, Land } from "./sites";

export interface Named { text: string; form: unknown }

/** The part of the language engine that history relies on. */
export interface Namer {
  readonly list: readonly Tongue[];
  root(year: number, cause: number): Tongue;
  diverge(parent: number, year: number, cause: number, contact?: number): Tongue;
  placeName(tongue: number, concepts: Concept[], rng: Rng, year: number): Named & { gloss: string };
  evolveName(form: unknown, from: number, to: number, year: number): Named;
  adaptName(form: unknown, to: number, year: number): Named;
  personName(tongue: number, rng: Rng): string;
  godName(tongue: number, rng: Rng): string;
  peopleName(tongue: number, rng: Rng): string;
  polityName(tongue: number, base: Named, rng: Rng, year: number): string;
}

export const TECHS = ["irrigation", "sailing", "bronze", "writing", "riding", "iron", "coinage", "plough", "compass", "printing"] as const;
export type Tech = (typeof TECHS)[number];

export interface Link { to: number; cost: number; path: number[]; sea: boolean; route: number }

export interface Town extends Settlement {
  feature: Feature;
  people_: number;
  faith_: number;
  realm: number;
  since: number;
  pop: number;
  fields: number[];
  links: Link[];
  /** Chronicle entry through which each technology arrived, or -1. */
  knows: Int32Array;
  trouble: { cause: number; until: number } | null;
  restless: number;
}

export interface Realm extends Polity {
  towns: Set<number>;
  ruler: { name: string; skill: number; until: number; cause: number };
  faith: number;
  size: number;
}

export interface War { by: number; on: number; since: number; until: number; cause: number; score: number }

export interface Reach { cells: number[]; cost: Float32Array; prev: Int32Array; sea: Int32Array; done: Uint8Array }

export class Sim {
  year = FIRST_YEAR;
  readonly towns: Town[] = [];
  readonly realms: Realm[] = [];
  readonly peoples: People[] = [];
  readonly faiths: Faith[] = [];
  readonly routes: Route[] = [];
  readonly riverNames: History["riverNames"] = new Map();
  readonly rangeNames: History["rangeNames"] = new Map();
  readonly truces = new Map<string, number>();
  readonly claimed: Int32Array;
  readonly townAt = new Map<number, number>();
  private readonly usedNames = new Set<string>();
  /** Harvest multiplier for each cell this turn. */
  readonly weather: Float32Array;
  wars: War[] = [];
  private readonly reach: Reach;
  private readonly friction: Float32Array;

  constructor(readonly planet: Planet, readonly land: Land, readonly tongues: Namer, readonly rng: Rng) {
    this.claimed = new Int32Array(planet.grid.count).fill(-1);
    this.weather = new Float32Array(planet.grid.count).fill(1);
    const n = planet.grid.count, { terrain: { elevation }, climate, water } = planet;
    this.reach = { cells: [], cost: new Float32Array(n).fill(Infinity), prev: new Int32Array(n), sea: new Int32Array(n), done: new Uint8Array(n) };
    this.friction = elevation.map((h, c) => h <= 0 ? 0.45
      : 1 + land.steep[c]! / 260 + (climate.temperature[c]! < -4 ? 3 : 0) - (water.riverAt[c]! >= 0 ? 0.25 : 0));
  }

  get turn(): number { return turnOf(this.year); }
  get living(): Town[] { return this.towns.filter((t) => t.ended === null); }

  record(kind: CauseKind, cell: number, title: string, text: string, because: (number | undefined | null)[]): number {
    const cited = [...new Set(because.filter((b): b is number => b !== undefined && b !== null && b >= 0))];
    return this.planet.chronicle.record({ kind, year: this.year, cell, title, text, because: cited });
  }

  cause(id: number): Cause { return this.planet.chronicle.all[id]!; }
  name(t: Town): string { return t.names[t.names.length - 1]!.text; }
  tongueOf(t: Town): number { return this.peoples[t.people_]!.tongue; }
  /** Coins a place name, trying again when somewhere else already has it. */
  coin(tongue: number, draw: () => Concept[]): Named & { gloss: string } {
    let name = this.tongues.placeName(tongue, draw(), this.rng, this.year);
    for (let i = 0; i < 16 && this.usedNames.has(name.text); i++) name = this.tongues.placeName(tongue, draw(), this.rng, this.year);
    this.usedNames.add(name.text);
    return name;
  }

  recentTrouble(t: Town): number { return t.trouble && t.trouble.until >= this.year ? t.trouble.cause : -1; }
  vex(t: Town, cause: number, years: number): void { t.trouble = { cause, until: this.year + years }; }
  has(t: Town, tech: Tech): boolean { return t.knows[TECHS.indexOf(tech)]! >= 0; }
  learnt(t: Town, tech: Tech): number { return t.knows[TECHS.indexOf(tech)]!; }

  /** Cheapest travel from a cell outward. Open water is only crossed as far as the travellers' boats allow. The result is reused by the next call. */
  explore(from: number, reach: number, seaReach: number): Reach {
    const { grid, terrain: { elevation } } = this.planet, { cost, prev, sea, cells, done } = this.reach, heap = new MinHeap();
    for (const c of cells) { cost[c] = Infinity; done[c] = 0; }
    cells.length = 0;
    cost[from] = 0; prev[from] = -1; sea[from] = 0;
    cells.push(from);
    heap.push(from, 0);
    while (heap.size > 0) {
      const c = heap.pop();
      if (done[c]) continue;
      done[c] = 1;
      const dry = elevation[c]! > 0;
      for (let k = c * 6, end = k + grid.degree[c]!; k < end; k++) {
        const m = grid.nbr[k]!, wet = elevation[m]! <= 0, afloat = sea[c]! + (wet ? 1 : 0);
        if (afloat > seaReach) continue;
        const next = cost[c]! + this.friction[m]! + (wet === dry ? 0.8 : 0);
        if (next > reach || cost[m]! <= next) continue;
        if (cost[m] === Infinity) cells.push(m);
        cost[m] = next; prev[m] = c; sea[m] = afloat;
        heap.push(m, next);
      }
    }
    return this.reach;
  }

  snapshot(): void {
    const turn = this.turn;
    for (const t of this.towns) {
      if (t.ended !== null) continue;
      t.population[turn] = Math.round(t.pop); t.polity[turn] = t.realm; t.people[turn] = t.people_; t.faith[turn] = t.faith_;
    }
  }
}

export const blankTurns = () => ({
  population: new Uint32Array(TURNS), polity: new Int16Array(TURNS).fill(-1),
  people: new Int16Array(TURNS).fill(-1), faith: new Int16Array(TURNS).fill(-1),
});
