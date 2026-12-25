import { Noise } from "../core/noise";
import { Rng } from "../core/rng";
import { radiusFor } from "./footprint";
import { FIRST_YEAR, turnOf, YEARS_PER_TURN, type Settlement } from "../sim/people";

export interface Street { points: [number, number][]; width: number; year: number }
export type BuildingKind = "hut" | "house" | "tenement" | "hall" | "warehouse";
/** Coordinates are metres east (x) and north (y) of the town's site. `angle` turns the building's front, counter-clockwise from east. */
export interface Building { x: number; y: number; angle: number; width: number; depth: number; height: number; year: number; /** Year it was cleared to build something better. */ cleared?: number; kind: BuildingKind; shade: number }
/** `breaks` are the points in water or far from any house, where the wall stops. */
export interface Wall { points: [number, number][]; gates: number[]; breaks: number[]; year: number }
export interface Monument { x: number; y: number; angle: number; size: number; year: number; kind: Settlement["monuments"][number]["kind"]; name: string; cause: number }
export interface Bridge { from: [number, number]; to: [number, number]; width: number; year: number }
export interface TownPlan { radius: number; streets: Street[]; bridges: Bridge[]; buildings: Building[]; walls: Wall[]; monuments: Monument[]; harbour: [number, number] | null }

/** The ground a town is laid out on. */
export interface Site { wet(x: number, y: number): boolean; slope(x: number, y: number): number }

const MAX_BUILDINGS = 18_000, STEP = 14, CORE = 26, MAIN = 9;
/** Year from which huts begin to give way to houses. */
const BRICK = -3800;
/** Widest patch, in metres, that a town leaves without a street. */
const GAP = 62;

/** A road out of town, as points in metres that start near the middle. */
export type Road = [number, number][];

/** Lays out everything a town ever built. Filter by year to see it at any moment of its life. */
export function planTown(town: Settlement, roads: Road[], site: Site, seed: string): TownPlan {
  const rng = new Rng(`${seed}/town${town.id}`), bend = new Noise(rng.fork("bend"));
  const reached = growth(town), peak = Math.max(...town.population), radius = radiusFor(peak);
  const yearAt = (r: number) => reached.find((g) => g.radius >= r)?.year ?? Infinity;
  const depth = 3 + Math.max(0, Math.round(Math.log2(radius / 350))), streets: Street[] = [], bridges: Bridge[] = [], taken = new Buckets(40);

  const trodden = spread(roads), headings = trodden.length > 0 ? trodden.map(headingOf) : [rng.range(0, Math.PI)];
  if (headings.length === 1) headings.push(headings[0]! + Math.PI + rng.range(-0.3, 0.3));
  interface Seed { x: number; y: number; heading: number; width: number; rank: number; from: number; road?: Road }
  const queue: Seed[] = headings.map((heading, i) => ({ x: Math.cos(heading) * CORE, y: Math.sin(heading) * CORE, heading, width: MAIN, rank: 0, from: -1, road: trodden[i] }));
  const grow = () => { while (queue.length > 0) {
    queue.sort((a, b) => b.rank * 160 + Math.hypot(b.x, b.y) - (a.rank * 160 + Math.hypot(a.x, a.y)));
    const s = queue.pop()!, points: [number, number][] = [[s.x, s.y]], id = streets.length;
    let { x, y, heading } = s, joined = false;
    const limit = s.rank === 0 ? radius * 1.12 : s.rank === 1 ? 190 + radius * 0.35 : 170;
    for (let run = 0; run < limit && !joined; run += STEP) {
      const ahead = s.road?.find((p) => Math.hypot(...p) > Math.hypot(x, y) + STEP * 1.5);
      heading = ahead ? Math.atan2(ahead[1] - y, ahead[0] - x) : heading + 0.16 * bend.at(x / 130, y / 130, s.rank * 7.7);
      let nx = x + Math.cos(heading) * STEP, ny = y + Math.sin(heading) * STEP;
      if (s.rank < 2 && site.wet(nx, ny)) {
        const far = opposite(site, x, y, heading);
        if (!far || bridges.some((b) => Math.hypot(b.from[0] - x, b.from[1] - y) < 160 || Math.hypot(b.to[0] - x, b.to[1] - y) < 160)) break;
        bridges.push({ from: [x, y], to: far, width: s.width, year: yearAt(Math.hypot(...far)) });
        [nx, ny] = far;
      }
      if (Math.hypot(nx, ny) > radius * 1.1 || site.wet(nx, ny) || (s.rank > 0 && site.slope(nx, ny) > 0.5)) break;
      const hit = taken.near(nx, ny, s.rank === 0 ? 5 : 17, (e) => e.id !== id && !(e.id === s.from && run < 45));
      x = hit ? hit.x : nx; y = hit ? hit.y : ny; joined = !!hit;
      points.push([x, y]);
    }
    if (points.length < 3) continue;
    points.forEach(([px, py]) => taken.add({ x: px, y: py, id, r: s.width / 2 }));
    streets.push({ points, width: s.width, year: yearAt(Math.hypot(s.x, s.y)) });
    if (s.rank >= depth) continue;
    let next = rng.range(35, 70);
    for (let i = 1, run = 0; i < points.length - 1; i++) {
      run += STEP;
      if (run < next || bridges.some((b) => b.from[0] === points[i]![0] && b.from[1] === points[i]![1])) continue;
      next = run + rng.range(44, 84);
      const [px, py] = points[i]!, [qx, qy] = points[i + 1]!, along = Math.atan2(qy - py, qx - px);
      for (const side of [-1, 1]) if (rng.chance(0.93)) queue.push({
        x: px, y: py, heading: along + side * (Math.PI / 2 + rng.range(-0.16, 0.16)), width: s.rank === 0 ? 6 : 4.5, rank: s.rank + 1, from: id });
    }
  } };
  grow();
  // Lanes reach into whatever the main streets left empty, from the middle outward.
  const gaps: [number, number][] = [], n = Math.ceil(radius / GAP);
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) gaps.push([(i + rng.range(-0.3, 0.3)) * GAP, (j + rng.range(-0.3, 0.3)) * GAP]);
  for (const [x, y] of gaps.filter((g) => Math.hypot(...g) < radius).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))) {
    if (site.wet(x, y) || site.slope(x, y) > 0.45 || taken.near(x, y, GAP * 0.55, () => true)) continue;
    const from = taken.near(x, y, 260, (m) => m.id >= 0);
    if (!from) continue;
    queue.push({ x: from.x, y: from.y, heading: Math.atan2(y - from.y, x - from.x), width: 4.5, rank: 1, from: from.id });
    grow();
  }

  const monuments = placeMonuments(town, rng.fork("monuments"), site, taken, reached);
  const harbour = findHarbour(town, site, radius);
  const buildings = placeBuildings(town, rng.fork("buildings"), streets, site, taken, yearAt, harbour, radius);
  const last = buildings[buildings.length - 1], edge = last ? Math.hypot(last.x, last.y) : 0;
  const kept = streets.filter((s) => s.year < Infinity && (s.width === MAIN || Math.hypot(...s.points[0]!) < edge)), lands = ({ to }: Bridge) => kept.some((s) => s.points.some(([x, y]) => Math.hypot(x - to[0], y - to[1]) < 20));
  return { radius, streets: kept, bridges: bridges.filter((b) => b.year < Infinity && lands(b)), buildings, monuments, harbour, walls: raiseWalls(town, rng.fork("walls"), streets, buildings, headings.length, site) };
}

/** The far bank straight ahead, if the water is narrow enough to bridge. */
function opposite(site: Site, x: number, y: number, heading: number): [number, number] | null {
  for (let d = STEP * 2; d < 190; d += 6) {
    const p: [number, number] = [x + Math.cos(heading) * d, y + Math.sin(heading) * d];
    if (!site.wet(...p)) return p;
  }
  return null;
}

/** The first year in which each successively larger radius was reached. */
function growth(town: Settlement): { year: number; radius: number }[] {
  const steps: { year: number; radius: number }[] = [];
  let widest = 0;
  for (let t = turnOf(town.founded); t < town.population.length; t++) {
    const r = radiusFor(town.population[t]!);
    if (r <= widest) continue;
    widest = r;
    steps.push({ year: FIRST_YEAR + t * YEARS_PER_TURN, radius: r });
  }
  return steps;
}

const headingOf = (road: Road) => { const [x, y] = road.find((p) => Math.hypot(...p) > CORE * 3) ?? road[road.length - 1]!; return Math.atan2(y, x); };

/** Drops roads that would leave town almost side by side. */
function spread(roads: Road[]): Road[] {
  const kept: Road[] = [];
  for (const a of roads) if (a.length > 0 && kept.every((b) => Math.cos(headingOf(a) - headingOf(b)) < 0.8)) kept.push(a);
  return kept;
}

function placeMonuments(town: Settlement, rng: Rng, site: Site, taken: Buckets, reached: { year: number; radius: number }[]): Monument[] {
  return town.monuments.flatMap(({ year, kind, name, cause }, i) => {
    const then = reached.findLast((g) => g.year <= year)?.radius ?? 100, size = kind === "palace" ? 34 : kind === "temple" ? 26 : 20;
    for (let tries = 0; tries < 60; tries++) {
      const r = i === 0 && tries === 0 ? 0 : rng.range(0.1, kind === "tomb" ? 1.05 : 0.7) * then, a = rng.range(0, 2 * Math.PI);
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (site.wet(x, y) || site.slope(x, y) > 0.35 || (r > 0 && taken.near(x, y, size * 0.85, () => true))) continue;
      taken.add({ x, y, id: -1, r: size * 0.8 });
      return [{ x, y, angle: rng.range(0, Math.PI), size, year, kind, name, cause }];
    }
    return [];
  });
}

function placeBuildings(
  town: Settlement, rng: Rng, streets: Street[], site: Site, taken: Buckets, yearAt: (r: number) => number, harbour: [number, number] | null, radius: number,
): Building[] {
  const lots: Building[] = [];
  for (const street of streets) for (const side of [-1, 1]) {
    let skip = rng.range(2, 9);
    for (let i = 1; i < street.points.length; i++) {
      const [ax, ay] = street.points[i - 1]!, [bx, by] = street.points[i]!, length = Math.hypot(bx - ax, by - ay), along = Math.atan2(by - ay, bx - ax);
      if (length > STEP * 1.8) continue;
      while (skip < length) {
        const px = ax + ((bx - ax) * skip) / length, py = ay + ((by - ay) * skip) / length, r = Math.hypot(px, py), first = yearAt(r);
        const width = rng.range(7, 13), depth = rng.range(8, 13), inset = street.width / 2 + depth / 2 + rng.range(0.6, 2);
        const x = px - Math.sin(along) * inset * side, y = py + Math.cos(along) * inset * side;
        skip += width + (rng.chance(0.12) ? rng.range(4, 14) : 0.5);
        if (first === Infinity || r < CORE || site.wet(x, y) || site.slope(x, y) > 0.55) continue;
        if (taken.near(x, y, Math.min(width, depth) * 0.5, () => true)) continue;
        taken.add({ x, y, id: -2, r: Math.max(width, depth) * 0.42 });
        const built = first + Math.floor(rng.range(0, 25)), fire = town.burned.find((y0) => y0 > built && rng.chance(0.4)), end = town.ended ?? Infinity;
        const spot = { x, y, angle: along + (side > 0 ? 0 : Math.PI), width, depth, shade: rng.next() }, docks = harbour && Math.hypot(x - harbour[0], y - harbour[1]) < 130;
        // What burned is rebuilt, unless the town died with it.
        for (const [year, until] of [[built, fire], ...(fire === undefined ? [] : [[fire + Math.floor(rng.range(0, 25)), undefined] as const])] as const) {
          let since = year;
          if (since >= end) continue;
          if (since < BRICK) {
            since = BRICK + Math.floor(rng.range(0, 1500));
            const stays = since >= (until ?? end);
            lots.push({ ...spot, height: rng.range(2.4, 3.4), year, cleared: stays ? until : since, kind: "hut" });
            if (stays) continue;
          }
          const crowd = Math.exp(-r / (260 + radius * 0.22)) * Math.min(1, Math.max(0, (since + 5400) / 3000));
          const kind: BuildingKind = docks && rng.chance(0.4) ? "warehouse" : crowd > 0.5 && rng.chance(0.6) ? "tenement" : rng.chance(0.03) ? "hall" : "house";
          const height = kind === "tenement" ? rng.range(8, 14) : kind === "hall" ? rng.range(7, 10) : rng.range(3.4, 5) + crowd * 4;
          lots.push({ ...spot, height, year: since, cleared: until, kind });
        }
      }
      skip -= length;
    }
  }
  return lots.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)).slice(0, MAX_BUILDINGS);
}

/** Each wall rings the town as large as it was when the wall went up, with a gate wherever a main road crosses it. */
function raiseWalls(town: Settlement, rng: Rng, streets: Street[], buildings: Building[], mains: number, site: Site): Wall[] {
  const wobble = new Noise(rng), walls: Wall[] = [];
  for (const year of town.walls) {
    const r = radiusFor(town.population[turnOf(year)]!) * 1.04 + 10, before = walls[walls.length - 1];
    if (r < 60 || (before && r < Math.hypot(...before.points[0]!) * 1.25)) continue;
    const count = Math.max(24, Math.round((2 * Math.PI * r) / 22)), points: [number, number][] = [];
    for (let i = 0; i < count; i++) {
      const a = (2 * Math.PI * i) / count, q = r * (1 + 0.13 * wobble.at(Math.cos(a) * 1.6 + year, Math.sin(a) * 1.6, 0.5));
      points.push([Math.cos(a) * q, Math.sin(a) * q]);
    }
    const gates = streets.slice(0, mains).flatMap((s) => {
      const out = s.points.find(([x, y]) => Math.hypot(x, y) > r);
      if (!out) return [];
      return [Math.round(((Math.atan2(out[1], out[0]) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * count) % count];
    });
    const guards = ([x, y]: [number, number]) => buildings.some((b) => b.year <= year + 150 && Math.hypot(b.x - x, b.y - y) < Math.max(140, r * 0.3));
    const breaks = points.flatMap((p, i) => (site.wet(...p) || !guards(p) ? [i] : []));
    if (breaks.length < count) walls.push({ points, gates, breaks, year });
  }
  return walls;
}

function findHarbour(town: Settlement, site: Site, radius: number): [number, number] | null {
  if (!town.coastal && town.river < 0) return null;
  for (let r = 30; r < radius * 1.1; r += 12) for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24, x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (site.wet(x, y)) return [x, y];
  }
  return null;
}

interface Mark { x: number; y: number; id: number; r: number }

/** Spatial hash of circles, for quick "is anything in the way?" checks. */
class Buckets {
  private readonly cells = new Map<number, Mark[]>();
  private widest = 0;
  constructor(private readonly size: number) {}

  add(m: Mark): void {
    const key = this.key(Math.floor(m.x / this.size), Math.floor(m.y / this.size)), cell = this.cells.get(key);
    this.widest = Math.max(this.widest, m.r);
    if (cell) cell.push(m); else this.cells.set(key, [m]);
  }

  /** The closest mark whose edge lies within `gap` of a point. */
  near(x: number, y: number, gap: number, accept: (m: Mark) => boolean): Mark | undefined {
    const reach = Math.ceil((gap + this.widest) / this.size), cx = Math.floor(x / this.size), cy = Math.floor(y / this.size);
    let best: Mark | undefined, bestDist = Infinity;
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cy - reach; j <= cy + reach; j++) {
      for (const m of this.cells.get(this.key(i, j)) ?? []) {
        const d = Math.hypot(m.x - x, m.y - y);
        if (d - m.r < gap && d < bestDist && accept(m)) { best = m; bestDist = d; }
      }
    }
    return best;
  }

  private key(i: number, j: number): number { return (i + 4096) * 8192 + j + 4096; }
}
