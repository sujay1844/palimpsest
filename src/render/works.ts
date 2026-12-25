import { DataTexture, FloatType, NearestFilter, RGBAFormat } from "three";
import type { Grid } from "../core/grid";
import { Rng } from "../core/rng";
import { fieldsFor, radiusFor } from "../city/footprint";
import { FIRST_YEAR, LAST_YEAR, turnOf, type History, type Settlement } from "../sim/people";
import { indexSegments, type Lines } from "./channels";
import { RADIUS } from "./relief";
import { SlopeNoise } from "./slopenoise";
import { unit, type Vec } from "./vec";

/** What people have done to the land: every road ever trodden, and where each town stood. */
export interface Works {
  roads: Lines;
  /** Years each road opened and fell out of use, as `yearCode`s. */
  opened: Uint8Array;
  closed: Uint8Array;
  site: Float64Array;
  /** Towns near cell `c`, as `near[first[c] .. first[c + 1]]`. */
  first: Uint32Array;
  near: Uint32Array;
}

const STEPS = 20, TOWN_ROW = 128;
/** Squeezes the whole of history into a byte; 0 is before it and 255 never comes. */
export const yearCode = (year: number) => 1 + ((year - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR)) * 252;

export const NO_WORKS = (grid: Grid): Works => {
  const none = new Float64Array(0), first = new Uint32Array(grid.count + 1);
  return { roads: { point: none, run: new Int32Array(0), first, segment: new Uint32Array(0) }, opened: new Uint8Array(0), closed: new Uint8Array(0), site: none, first, near: new Uint32Array(0) };
};

/** Treads the roads into the country, from town to town through whatever towns lie between. */
export function layWorks(seed: string, grid: Grid, { settlements, routes }: History): Works {
  const wander = new SlopeNoise(new Rng(`${seed}/roads`)), townAt = new Map(settlements.map((t) => [t.cell, t.site]));
  const point: number[] = [], run: number[] = [], roads = routes.filter((r) => r.kind === "road").sort((a, b) => a.opened - b.opened);
  const stray = (c: number): Vec => {
    const [x, y, z] = grid.pos.subarray(c * 3, c * 3 + 3) as unknown as Vec, push = (o: number) => 0.0028 * wander.at(x * 190 + o, y * 190, z * 190 - o);
    return unit([x + push(5), y + push(31), z + push(77)]);
  };
  roads.forEach(({ a, b, cells }, id) => {
    const inner = cells.slice(1, -1).map((c) => townAt.get(c) ?? stray(c)), knots = [settlements[b]!.site, ...inner, settlements[a]!.site], ends = [knots[0]!, ...knots, knots[knots.length - 1]!];
    for (let i = 1; i + 2 < ends.length; i++) {
      const [p0, p1, p2, p3] = [ends[i - 1]!, ends[i]!, ends[i + 1]!, ends[i + 2]!], last = i + 3 === ends.length;
      for (let s = 0; s < STEPS + (last ? 1 : 0); s++) {
        const t = s / STEPS, curve = (k: 0 | 1 | 2) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3);
        const [x, y, z] = unit([curve(0), curve(1), curve(2)]), loose = 0.00042 * Math.min(1, 6 * t * (1 - t)), push = (o: number) => loose * wander.at(x * 620 + o, y * 620, z * 620 + o);
        point.push(...unit([x + push(11), y + push(43), z + push(89)]));
        run.push(id);
      }
    }
  });
  const lines = { point: Float64Array.from(point), run: Int32Array.from(run) };
  return {
    roads: { ...lines, ...indexSegments(grid, lines, 0) }, opened: Uint8Array.from(roads, (r) => yearCode(r.opened)), closed: Uint8Array.from(roads, (r) => (r.closed === null ? 255 : yearCode(r.closed))),
    site: Float64Array.from(settlements.flatMap((t) => t.site)), ...neighbourhoods(grid, settlements),
  };
}

/** Lists the towns within a couple of cells of every cell. */
function neighbourhoods(grid: Grid, towns: readonly Settlement[]): Pick<Works, "first" | "near"> {
  const lists: number[][] = Array.from({ length: grid.count }, () => []);
  for (const { id, cell } of towns) {
    let ring = [cell];
    const seen = new Set(ring);
    for (let d = 0; d < 3; d++) {
      for (const c of ring) lists[c]!.push(id);
      ring = ring.flatMap((c) => [...grid.nbr.subarray(c * 6, c * 6 + grid.degree[c]!)]).filter((c) => !seen.has(c) && seen.add(c));
    }
  }
  const first = new Uint32Array(grid.count + 1);
  lists.forEach((l, c) => { first[c + 1] = first[c]! + l.length; });
  return { first, near: Uint32Array.from(lists.flat()) };
}

/** The state of every town in the year on show, for the terrain to paint streets, fields and lamplight. */
export class Census {
  readonly uniforms;
  private readonly rows: Float32Array;

  constructor(site: Float64Array) {
    const towns = Math.max(1, site.length / 3), high = Math.ceil(towns / TOWN_ROW);
    this.rows = new Float32Array(TOWN_ROW * high * 8);
    for (let t = 0; t < site.length / 3; t++) this.rows.set(site.subarray(t * 3, t * 3 + 3), t * 8);
    const table = new DataTexture(this.rows, TOWN_ROW * 2, high, RGBAFormat, FloatType);
    Object.assign(table, { minFilter: NearestFilter, magFilter: NearestFilter, needsUpdate: true });
    this.uniforms = { uTowns: { value: table }, uYearCode: { value: 0 } };
  }

  take(towns: readonly Settlement[], year: number): void {
    const turn = turnOf(year);
    for (const { id, population, ended } of towns) {
      const people = population[turn]!, gone = ended !== null && year >= ended ? Math.exp((ended - year) / 700) : 0, before = gone > 0 ? Math.max(...population) : 0;
      this.rows[id * 8 + 3] = people > 0 ? radiusFor(people) : radiusFor(before) * gone;
      this.rows[id * 8 + 4] = fieldsFor(people);
      this.rows[id * 8 + 5] = people > 0 ? 1 : 0;
    }
    this.uniforms.uTowns.value.needsUpdate = true;
    this.uniforms.uYearCode.value = yearCode(year);
  }

  dispose(): void { this.uniforms.uTowns.value.dispose(); }
}

/** Metres between two unit vectors, for places close together. */
export const metresApart = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) * RADIUS;
