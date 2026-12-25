import type { Chronicle } from "../core/causes";
import type { Grid } from "../core/grid";
import type { Climate } from "./climate";
import { CELL_KM2 } from "./scale";
import { drain, type Drainage, type Terrain } from "./terrain";

export interface River {
  id: number;
  /** Main stem from mouth (or confluence) up to the source. */
  cells: number[];
  /** Flow at the lower end, in cubic metres per second. */
  discharge: number;
  /** River this one joins, or -1 when it reaches the sea. */
  parent: number;
  cause: number;
}

export interface Hydrology extends Drainage {
  discharge: Float32Array;
  /** Depth of standing fresh water in metres, 0 where there is none. */
  lake: Float32Array;
  rivers: River[];
  /** River passing through each cell, or -1. */
  riverAt: Int32Array;
}

export const RIVER_FLOW = 14, RIVERS_YEAR = -11_000;

export function traceRivers(grid: Grid, terrain: Terrain, climate: Climate, chronicle: Chronicle): Hydrology {
  const { elevation, cause } = terrain, drainage = drain(grid, elevation), { flowTo, filled, order } = drainage;
  const n = grid.count, discharge = new Float32Array(n), perMm = (CELL_KM2 * 1000) / 31_557_600;
  for (let i = order.length - 1; i >= 0; i--) {
    const c = order[i]!, p = climate.rain[c]!, thirst = Math.max(120, 45 * (climate.temperature[c]! + 6));
    discharge[c]! += (p - p / Math.sqrt(1 + (p / thirst) ** 2)) * perMm;
    discharge[flowTo[c]!]! += discharge[c]!;
  }
  const lake = filled.map((w, c) => (elevation[c]! > 0 && w - elevation[c]! > 4 && discharge[c]! > 3 ? w - elevation[c]! : 0));

  const upstream = new Int32Array(n).fill(-1);
  for (const c of order) {
    const down = flowTo[c]!;
    if (upstream[down]! < 0 || discharge[c]! > discharge[upstream[down]!]!) upstream[down] = c;
  }
  const rivers: River[] = [], riverAt = new Int32Array(n).fill(-1);
  for (const c of order) {
    const down = flowTo[c]!, fromSea = elevation[down]! <= 0;
    if (discharge[c]! < RIVER_FLOW || riverAt[c]! >= 0 || (!fromSea && riverAt[down]! < 0)) continue;
    const cells: number[] = [];
    for (let at = c; at >= 0 && discharge[at]! >= RIVER_FLOW; at = upstream[at]!) { cells.push(at); riverAt[at] = rivers.length; }
    const parent = fromSea ? -1 : riverAt[down]!, source = cells[cells.length - 1]!, peak = Math.round(filled[source]!);
    rivers.push({
      id: rivers.length, cells, discharge: discharge[c]!, parent,
      cause: chronicle.record({
        kind: "river", year: RIVERS_YEAR, cell: c, title: parent < 0 ? "A river to the sea" : "A tributary",
        because: parent < 0 ? [cause[source]!] : [cause[source]!, rivers[parent]!.cause],
        text: `Rain and snowmelt gathered ${peak} m up and cut this course downhill as the ice age ended.`,
      }),
    });
  }
  return { ...drainage, discharge, lake, rivers, riverAt };
}
