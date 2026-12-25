import { FIRST_YEAR, LAST_YEAR, nameAt, peopleIn, turnOf, YEARS_PER_TURN, type Settlement, type World } from "../sim/people";
import { landward } from "../render/genesis";
import type { Layer, Selection } from "./store";
import type { Vec3 } from "./view";

/** Lookups over a finished world that several panels share. */
export class Atlas {
  /** Nearest settlements of each cell within its hinterland, closest first; the living one at a given year claims the land. */
  private readonly hinterland: number[][];
  private readonly townOfCause = new Map<number, number>();

  constructor(readonly world: World) {
    const { grid, terrain: { elevation }, history: { settlements } } = world;
    this.hinterland = Array.from({ length: grid.count }, () => []);
    for (const s of settlements) {
      this.townOfCause.set(s.cause, s.id);
      const seen = new Set([s.cell]);
      let ring = [s.cell];
      for (let d = 0; d <= 4; d++) {
        const next: number[] = [];
        for (const c of ring) {
          this.hinterland[c]!.push(s.id + d * 1e6);
          for (let k = 0; k < grid.degree[c]!; k++) {
            const m = grid.nbr[c * 6 + k]!;
            if (!seen.has(m) && elevation[m]! > 0) { seen.add(m); next.push(m); }
          }
        }
        ring = next;
      }
    }
    for (const near of this.hinterland) near.sort((a, b) => a - b);
  }

  town(id: number): Settlement { return this.world.history.settlements[id]!; }
  townFoundedBy(cause: number): number | undefined { return this.townOfCause.get(cause); }
  name(t: Settlement, year: number): string { return nameAt(t.names, year)!.text; }

  /** The year closest to a given one in which something chosen can be seen. */
  yearToSee({ kind, id }: NonNullable<Selection>, year: number): number {
    if (kind !== "town") return year < FIRST_YEAR ? LAST_YEAR : year;
    const { founded, ended } = this.town(id);
    if (year >= founded) return year;
    return ended === null ? LAST_YEAR : ended - YEARS_PER_TURN;
  }

  position(cell: number): Vec3 { const p = this.world.grid.pos; return [p[cell * 3]!, p[cell * 3 + 1]!, p[cell * 3 + 2]!]; }

  /** Where to look from to see the side of the planet with the most land. */
  landward(): Vec3 { return landward(this.world.grid.pos, this.world.terrain.elevation); }

  /** The town whose land a cell belongs to in a given year. */
  townOf(cell: number, year: number): Settlement | undefined {
    const hit = this.hinterland[cell]!.find((key) => peopleIn(this.town(key % 1e6), year) > 0);
    return hit === undefined ? undefined : this.town(hit % 1e6);
  }

  colours(layer: Layer, year: number): Uint8Array | null {
    if (layer === "none") return null;
    const { history } = this.world, turn = turnOf(year), out = new Uint8Array(this.hinterland.length * 4);
    const shade = history.settlements.map((s): [number, number, number, number] => {
      if (layer === "realms") { const p = s.polity[turn]!; return p < 0 ? [150, 145, 130, 90] : [...hsl(history.polities[p]!.hue, 0.62, 0.52), 255]; }
      const id = layer === "peoples" ? s.people[turn]! : s.faith[turn]!;
      return id < 0 ? [140, 136, 126, 110] : [...hsl((this.family(layer, id) * 137.508 + id * 11) % 360, 0.55, 0.42 + 0.05 * (id % 5)), 255];
    });
    this.hinterland.forEach((near, c) => {
      const key = near.find((k) => history.settlements[k % 1e6]!.population[turn]! > 0);
      if (key !== undefined) out.set(shade[key % 1e6]!, c * 4);
    });
    return out;
  }

  /** Related peoples share a hue, so whole language families read as one region. */
  private family(layer: Layer, id: number): number {
    const all: readonly { parent: number }[] = layer === "peoples" ? this.world.history.peoples : this.world.history.faiths;
    let at = id;
    while (layer === "peoples" && all[at]!.parent >= 0) at = all[at]!.parent;
    return at;
  }
}

export function hsl(hue: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => { const k = (n + hue / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}
