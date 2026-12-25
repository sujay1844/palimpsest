import { Rng } from "../core/rng";
import type { Grid } from "../core/grid";
import type { Planet } from "../sim/planet";
import { RADIUS, type Relief } from "./relief";
import { SlopeNoise } from "./slopenoise";

/** Curves over the land as one long list of points. Segment `s` joins points `s` and `s + 1` when both belong to the same `run`. */
export interface Lines {
  point: Float64Array;
  run: Int32Array;
  /** Segments that matter to cell `c` are `segment[first[c] .. first[c + 1]]`. */
  first: Uint32Array;
  segment: Uint32Array;
}

/** River centrelines. A run is one river, numbered by id; the arms of a delta count upward from `rivers.length`. */
export interface Channels extends Lines {
  /** Water level in metres, half the channel's width in metres, and flow in cubic metres per second. */
  level: Float32Array;
  halfWidth: Float32Array;
  flow: Float32Array;
}

const STEPS = 24, DELTA_FLOW = 260;
/** Channel width in metres for a flow in cubic metres per second. */
export const riverWidth = (flow: number) => 7 * Math.sqrt(Math.max(0, flow));

type Vec = [number, number, number];
interface Knot { at: Vec; level: number; flow: number }

const unit = ([x, y, z]: Vec): Vec => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };

/** Threads smooth, meandering curves through the river cells and settles their water levels so they always run downhill. */
export function drawRivers({ seed, grid, water, terrain: { elevation } }: Planet, relief: Relief): Channels {
  const wander = new SlopeNoise(new Rng(`${seed}/rivers`)), { rivers, flowTo, discharge, filled } = water, cellM = relief.cell * RADIUS;
  const centre = (c: number): Vec => [grid.pos[c * 3]!, grid.pos[c * 3 + 1]!, grid.pos[c * 3 + 2]!];
  const place = new Map<number, Vec>();
  for (const { cells } of rivers) cells.forEach((c, i) => {
    const p = centre(c), down = centre(flowTo[c]!), up = centre(cells[Math.min(i + 1, cells.length - 1)]!);
    place.set(c, unit([p[0] * 2 + down[0] + up[0], p[1] * 2 + down[1] + up[1], p[2] * 2 + down[2] + up[2]]));
  });
  const point: number[] = [], level: number[] = [], halfWidth: number[] = [], flow: number[] = [], run: number[] = [];
  const levelAt = new Map<number, number>();

  const meander = ([x, y, z]: Vec): Vec => {
    relief.probe(x, y, z, 4000, false);
    const flat = Math.exp(-Math.max(0, relief.coarseGround) / 900), f = RADIUS / (cellM * 0.95), g = f * 2.3;
    const big = 0.27 * relief.cell * (0.3 + 0.7 * flat), small = 0.1 * relief.cell * flat;
    const push = (o: number) => big * wander.at(x * f + o, y * f, z * f) + small * wander.at(x * g, y * g + o, z * g);
    return unit([x + push(3.3), y + push(51.7), z + push(97.1)]);
  };

  /** Lays one course from its lower end to its source. `knots` carries an extra one at each end to steer the curve. */
  const lay = (id: number, knots: Knot[], floor: number, narrow: number) => {
    const start = level.length;
    for (let i = 1; i + 2 < knots.length; i++) {
      const [p0, p1, p2, p3] = [knots[i - 1]!, knots[i]!, knots[i + 1]!, knots[i + 2]!], last = i + 3 === knots.length;
      for (let s = 0; s < STEPS + (last ? 1 : 0); s++) {
        const t = s / STEPS, t2 = t * t, t3 = t2 * t;
        const curve = (k: 0 | 1 | 2) => 0.5 * (2 * p1.at[k] + (p2.at[k] - p0.at[k]) * t + (2 * p0.at[k] - 5 * p1.at[k] + 4 * p2.at[k] - p3.at[k]) * t2
          + (3 * p1.at[k] - p0.at[k] - 3 * p2.at[k] + p3.at[k]) * t3);
        const at = meander(unit([curve(0), curve(1), curve(2)])), q = p1.flow + (p2.flow - p1.flow) * t;
        relief.probe(...at, 3000, false);
        point.push(...at); run.push(id); flow.push(q); halfWidth.push((riverWidth(q) / 2) * narrow);
        const shore = Math.max(relief.coarseGround, relief.coarseWater);
        level.push(shore <= 0 ? 0 : Math.max(floor, Math.min(p1.level + (p2.level - p1.level) * t, relief.coarseGround - 1), 0.05));
      }
    }
    for (let i = level.length - 2; i >= start; i--) level[i] = Math.min(level[i]!, level[i + 1]!);
  };

  for (const { id, cells, parent } of rivers) {
    const mouth = flowTo[cells[0]!]!, floor = parent < 0 ? 0 : levelAt.get(mouth) ?? 0, begin = level.length;
    const knot = (c: number): Knot => ({ at: place.get(c) ?? centre(c), level: elevation[c]! <= 0 ? 0 : filled[c]!, flow: discharge[c]! });
    const course = [mouth, ...cells].map(knot), tail = course[0]!;
    // A river keeps its own flow up to the confluence rather than borrowing the larger one.
    tail.flow = course[1]!.flow; tail.level = Math.max(floor, Math.min(tail.level, course[1]!.level));
    const knots = [tail, ...course, course[course.length - 1]!];
    lay(id, knots, floor, 1);
    cells.forEach((c, i) => levelAt.set(c, level[Math.min(begin + (i + 1) * STEPS, level.length - 1)]!));
    if (parent >= 0 || tail.flow < DELTA_FLOW || cells.length < 3) continue;
    // Big rivers split into arms where they meet the sea.
    const root = course[1]!, sea = grid.nbr.subarray(mouth * 6, mouth * 6 + grid.degree[mouth]!);
    [...sea].filter((c) => elevation[c]! <= 0 && grid.angle(c, cells[0]!) < relief.cell * 1.9).slice(0, 3).forEach((c, arm) => {
      const end: Knot = { at: centre(c), level: 0, flow: root.flow * 0.3 };
      lay(rivers.length + id * 3 + arm, [end, end, { ...root, flow: root.flow * 0.3 }, course[2]!], 0, 0.8);
    });
  }

  const lines = { point: Float64Array.from(point), run: Int32Array.from(run) };
  return { ...lines, level: Float32Array.from(level), halfWidth: Float32Array.from(halfWidth), flow: Float32Array.from(flow), ...indexSegments(grid, lines, 3200) };
}

/** Lists, for every cell, the segments that come within `margin` metres of it. */
export function indexSegments(grid: Grid, { point, run }: Pick<Lines, "point" | "run">, margin: number): Pick<Lines, "first" | "segment"> {
  const cell = Math.sqrt((8 * Math.PI) / Math.sqrt(3) / grid.count), reach = cell * 0.62 + margin / RADIUS, lists: number[][] = Array.from({ length: grid.count }, () => []);
  for (let s = 0, hint = -1; s + 1 < run.length; s++) {
    if (run[s] !== run[s + 1]) { hint = -1; continue; }
    const x = (point[s * 3]! + point[s * 3 + 3]!) / 2, y = (point[s * 3 + 1]! + point[s * 3 + 4]!) / 2, z = (point[s * 3 + 2]! + point[s * 3 + 5]!) / 2;
    hint = grid.nearest(x, y, z, hint);
    lists[hint]!.push(s);
    for (let k = 0; k < grid.degree[hint]!; k++) {
      const m = grid.nbr[hint * 6 + k]!;
      if (Math.hypot(x - grid.pos[m * 3]!, y - grid.pos[m * 3 + 1]!, z - grid.pos[m * 3 + 2]!) < reach) lists[m]!.push(s);
    }
  }
  const first = new Uint32Array(grid.count + 1);
  lists.forEach((l, c) => { first[c + 1] = first[c]! + l.length; });
  return { first, segment: Uint32Array.from(lists.flat()) };
}
