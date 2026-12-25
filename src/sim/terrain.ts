import type { Grid } from "../core/grid";
import { MinHeap } from "../core/heap";
import { Noise } from "../core/noise";
import type { Rng } from "../core/rng";
import type { Tectonics } from "./tectonics";

export interface Drainage {
  /** Downstream neighbour, or -1 for ocean. */
  flowTo: Int32Array;
  /** Water surface: equals the ground except in lakes. */
  filled: Float32Array;
  /** Land cells ordered so that every cell comes after the one it drains into. */
  order: Int32Array;
}

export interface Terrain { elevation: Float32Array; cause: Int32Array; plate: Uint8Array }

const OCEAN_SHARE = 0.66, ROUNDS = 34;

/** Refines the tectonic crust onto the fine grid, then lets rivers carve it for tens of millions of years. */
export function carveTerrain(grid: Grid, tectonics: Tectonics, rng: Rng): Terrain {
  const n = grid.count, coarse = tectonics.grid, warp = new Noise(rng.fork("warp")), rough = new Noise(rng.fork("rough"));
  let elevation = new Float32Array(n);
  const uplift = new Float32Array(n), cause = new Int32Array(n), plate = new Uint8Array(n);
  const base = smooth(coarse, smooth(coarse, tectonics.elevation));
  for (let c = 0, hint = 0; c < n; c++) {
    const x = grid.pos[c * 3]!, y = grid.pos[c * 3 + 1]!, z = grid.pos[c * 3 + 2]!;
    const wx = x + 0.035 * warp.fbm(x * 9, y * 9, z * 9, 4), wy = y + 0.035 * warp.fbm(x * 9 + 40, y * 9, z * 9, 4);
    const wz = z + 0.035 * warp.fbm(x * 9, y * 9 + 40, z * 9, 4), l = Math.hypot(wx, wy, wz);
    const { cells, weights } = coarse.locate(wx / l, wy / l, wz / l, hint);
    hint = cells[0];
    const mix = (f: Float32Array) => f[cells[0]]! * weights[0] + f[cells[1]]! * weights[1] + f[cells[2]]! * weights[2];
    const h = mix(base);
    uplift[c] = mix(tectonics.recentUplift);
    cause[c] = tectonics.cause[hint]!;
    plate[c] = tectonics.plate[hint]!;
    const relief = 260 + Math.max(0, h) * 0.35 + uplift[c]! * 90;
    elevation[c] = h + relief * rough.fbm(x * 14, y * 14, z * 14, 5, 0.55);
  }
  elevation = settleHeights(elevation);

  for (let round = 0; round < ROUNDS; round++) {
    const { flowTo, filled, order } = drain(grid, elevation), area = new Float32Array(n).fill(1);
    for (let i = order.length - 1; i >= 0; i--) {
      const c = order[i]!;
      if (flowTo[c]! >= 0) area[flowTo[c]!]! += area[c]!;
    }
    for (const c of order) {
      const down = flowTo[c]!, h = elevation[c]!;
      if (filled[c]! > h + 1) { elevation[c] = h + (filled[c]! - h) * 0.22; continue; }
      const cut = 0.011 * Math.sqrt(area[c]!), floor = Math.max(0, elevation[down]!);
      elevation[c] = (h + uplift[c]! * 5 + cut * floor) / (1 + cut);
    }
    elevation = creep(grid, elevation, 0.035);
  }
  return { elevation, cause, plate };
}

/** Priority flood from the sea: finds every river's path downhill and fills depressions into lakes. */
export function drain(grid: Grid, elevation: Float32Array): Drainage {
  const n = grid.count, flowTo = new Int32Array(n).fill(-1), filled = Float32Array.from(elevation);
  const seen = new Uint8Array(n), order: number[] = [], heap = new MinHeap();
  for (let c = 0; c < n; c++) {
    if (elevation[c]! > 0) continue;
    seen[c] = 1;
    for (let k = 0; k < grid.degree[c]!; k++) {
      if (elevation[grid.nbr[c * 6 + k]!]! > 0) { heap.push(c, elevation[c]!); break; }
    }
  }
  while (heap.size > 0) {
    const c = heap.pop();
    if (elevation[c]! > 0) order.push(c);
    for (let k = 0; k < grid.degree[c]!; k++) {
      const m = grid.nbr[c * 6 + k]!;
      if (seen[m]) continue;
      seen[m] = 1;
      flowTo[m] = c;
      filled[m] = Math.max(elevation[m]!, filled[c]! + 0.01);
      heap.push(m, filled[m]!);
    }
  }
  return { flowTo, filled, order: Int32Array.from(order) };
}

function creep(grid: Grid, h: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  return h.map((v, c) => {
    if (v <= 0) return v;
    let sum = 0;
    for (let k = 0; k < grid.degree[c]!; k++) sum += h[grid.nbr[c * 6 + k]!]! - v;
    return Math.max(0.5, v + (rate * sum) / grid.degree[c]!);
  }) as Float32Array<ArrayBuffer>;
}

function smooth(grid: Grid, f: Float32Array): Float32Array {
  return f.map((v, c) => {
    let sum = v * 2;
    for (let k = 0; k < grid.degree[c]!; k++) sum += f[grid.nbr[c * 6 + k]!]!;
    return sum / (grid.degree[c]! + 2);
  });
}

/** Sets sea level, then maps land heights by rank onto an Earth-like curve: mostly plains, few summits. */
function settleHeights(h: Float32Array): Float32Array<ArrayBuffer> {
  const byHeight = Uint32Array.from(h.keys()).sort((a, b) => h[a]! - h[b]!), first = Math.floor(h.length * OCEAN_SHARE);
  const sea = h[byHeight[first]!]!, peak = Math.min(6500, Math.max(4200, h[byHeight[Math.floor(h.length * 0.999)]!]! - sea));
  const out = h.map((v) => Math.min(0, v - sea)) as Float32Array<ArrayBuffer>;
  for (let i = first; i < h.length; i++) {
    const q = (i - first + 1) / (h.length - first);
    out[byHeight[i]!] = peak * (0.12 * q + 0.88 * q ** 10);
  }
  return out;
}
