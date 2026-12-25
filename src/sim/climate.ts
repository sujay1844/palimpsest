import type { Grid } from "../core/grid";
import { Noise } from "../core/noise";
import type { Rng } from "../core/rng";
import type { Terrain } from "./terrain";

export const BIOMES = [
  "ocean", "ice", "tundra", "boreal", "temperate", "temperate rainforest", "steppe", "mediterranean",
  "desert", "cold desert", "savanna", "monsoon forest", "rainforest", "alpine",
] as const;
export type Biome = (typeof BIOMES)[number];

export interface Climate {
  /** Mean annual temperature in degrees C, and half the summer-winter difference. */
  temperature: Float32Array;
  seasonality: Float32Array;
  /** Annual rainfall in mm, and the part of it falling in each hemisphere's northern-summer half-year. */
  rain: Float32Array;
  summerRain: Float32Array;
  /** Mean surface wind, as eastward and northward components in [-1, 1]. */
  windEast: Float32Array;
  windNorth: Float32Array;
  biome: Uint8Array;
  /** Suitability for farming in [0, 1], before rivers are considered. */
  fertility: Float32Array;
}

const TILT_SHIFT = (9 * Math.PI) / 180, PASSES = 150, MEAN_LAND_RAIN = 820;

export function simulateClimate(grid: Grid, { elevation }: Terrain, rng: Rng): Climate {
  const drift = new Noise(rng), n = grid.count, seaTemp = new Float32Array(n), temperature = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const x = grid.pos[c * 3]!, y = grid.pos[c * 3 + 1]!, z = grid.pos[c * 3 + 2]!;
    // Warm and cold currents push the climate belts out of line with the parallels.
    const current = 9 * drift.fbm(x * 2.2, y * 2.2, z * 2.2, 3) + 3 * drift.fbm(x * 14, y * 14, z * 14, 4);
    seaTemp[c] = 28 - 50 * Math.sin(grid.latitude(c)) ** 2 + current;
    temperature[c] = seaTemp[c]! - 0.006 * Math.max(0, elevation[c]!);
  }
  const north = season(grid, elevation, seaTemp, temperature, TILT_SHIFT), south = season(grid, elevation, seaTemp, temperature, -TILT_SHIFT);
  const rain = north.rain.map((r, c) => r + south.rain[c]!), summerRain = north.rain;
  let total = 0, land = 0;
  for (let c = 0; c < n; c++) if (elevation[c]! > 0) { total += rain[c]!; land++; }
  const scale = (MEAN_LAND_RAIN * land) / total;
  const seasonality = new Float32Array(n), biome = new Uint8Array(n), fertility = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    rain[c]! *= scale; summerRain[c]! *= scale;
    const maritime = (north.maritime[c]! + south.maritime[c]!) / 2;
    seasonality[c] = 1.5 + 25 * Math.abs(Math.sin(grid.latitude(c))) * (1 - 0.72 * maritime);
    biome[c] = BIOMES.indexOf(classify(elevation[c]!, temperature[c]!, seasonality[c]!, rain[c]!, wetSummerShare(grid, c, rain, summerRain)));
    fertility[c] = elevation[c]! > 0 ? farming(temperature[c]!, seasonality[c]!, rain[c]!, steepness(grid, elevation, c)) : 0;
  }
  return {
    temperature, seasonality, rain, summerRain, biome, fertility,
    windEast: north.east.map((v, c) => (v + south.east[c]!) / 2), windNorth: north.north.map((v, c) => (v + south.north[c]!) / 2),
  };
}

/** Half a year of weather with the wind belts displaced toward the summer hemisphere. */
function season(grid: Grid, elevation: Float32Array, seaTemp: Float32Array, temperature: Float32Array, shift: number) {
  const n = grid.count, east = new Float32Array(n), north = new Float32Array(n), lift = new Float32Array(n);
  const inflow = new Float32Array(n * 6), climb = new Float32Array(n), hold = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const phi = grid.latitude(c) - shift, a = Math.min(Math.PI / 2, Math.abs(phi)), belt = Math.PI / 6;
    east[c] = a < belt ? -Math.cos(3 * a) : Math.sin(6 * (a - belt));
    north[c] = -0.55 * Math.sign(phi) * Math.sin(6 * a);
    // Air rises at the thermal equator and the polar front, and sinks, dry, over the subtropics.
    lift[c] = 0.16 + Math.exp(-((a / 0.17) ** 2)) + 0.5 * Math.exp(-(((a - 0.93) / 0.24) ** 2));
    hold[c] = Math.exp(0.055 * Math.min(30, temperature[c]!));
  }
  for (let c = 0; c < n; c++) {
    const x = grid.pos[c * 3]!, y = grid.pos[c * 3 + 1]!, z = grid.pos[c * 3 + 2]!, flat = Math.hypot(x, z) || 1e-9;
    const wx = east[c]! * (z / flat) + north[c]! * ((-x * y) / flat), wy = north[c]! * flat;
    const wz = east[c]! * (-x / flat) + north[c]! * ((-z * y) / flat);
    let sum = 0;
    for (let k = 0; k < grid.degree[c]!; k++) {
      const m = grid.nbr[c * 6 + k]! * 3;
      const dx = x - grid.pos[m]!, dy = y - grid.pos[m + 1]!, dz = z - grid.pos[m + 2]!;
      const w = Math.max(0, (dx * wx + dy * wy + dz * wz) / Math.hypot(dx, dy, dz)) + 0.06;
      inflow[c * 6 + k] = w; sum += w;
    }
    for (let k = 0; k < grid.degree[c]!; k++) {
      inflow[c * 6 + k]! /= sum;
      climb[c]! += inflow[c * 6 + k]! * (Math.max(0, elevation[c]!) - Math.max(0, elevation[grid.nbr[c * 6 + k]!]!));
    }
  }
  let wet = hold.map((h, c) => (elevation[c]! > 0 ? h * 0.3 : h)), maritime = elevation.map((h) => (h > 0 ? 0 : 1));
  let rain = new Float32Array(n);
  for (let pass = 0; pass < PASSES; pass++) {
    const nextWet = new Float32Array(n), nextSea = new Float32Array(n), fell = new Float32Array(n);
    for (let c = 0; c < n; c++) {
      let air = 0, sea = 0;
      for (let k = 0; k < grid.degree[c]!; k++) {
        const m = grid.nbr[c * 6 + k]!, w = inflow[c * 6 + k]!;
        air += w * wet[m]!; sea += w * maritime[m]!;
      }
      const ocean = elevation[c]! <= 0;
      if (ocean) air += (Math.exp(0.055 * seaTemp[c]!) - air) * 0.14;
      const share = Math.min(0.7, 0.045 * lift[c]! + Math.max(0, climb[c]!) * 0.00055 + 0.25 * Math.max(0, air / hold[c]! - 1));
      fell[c] = air * share * (climb[c]! < 0 ? Math.exp(climb[c]! / 500) : 1);
      nextWet[c] = air - fell[c]! * (ocean ? 1 : 0.62);
      nextSea[c] = ocean ? sea + (1 - sea) * 0.3 : sea * 0.965;
    }
    wet = nextWet; maritime = nextSea; rain = fell;
  }
  return { rain, maritime, east, north };
}

const wetSummerShare = (grid: Grid, c: number, rain: Float32Array, summer: Float32Array) => {
  const share = summer[c]! / Math.max(1e-6, rain[c]!);
  return grid.latitude(c) >= 0 ? share : 1 - share;
};

function classify(height: number, mean: number, swing: number, rain: number, summerShare: number): Biome {
  const warmest = mean + swing, coldest = mean - swing;
  if (height <= 0) return warmest < -4 ? "ice" : "ocean";
  if (warmest < 4) return "ice";
  if (warmest < 10) return height > 1500 ? "alpine" : "tundra";
  const need = 20 * Math.max(0, mean) + 280 * summerShare;
  if (rain < need * 0.5) return mean > 15 ? "desert" : "cold desert";
  if (rain < need) return mean > 19 ? "savanna" : "steppe";
  if (coldest > 15) return rain > 1900 ? "rainforest" : rain > 1150 ? "monsoon forest" : "savanna";
  if (coldest < -8) return warmest < 18 ? "boreal" : "temperate";
  if (summerShare < 0.42 && warmest > 19) return "mediterranean";
  return rain > 1500 ? "temperate rainforest" : "temperate";
}

function farming(mean: number, swing: number, rain: number, steep: number): number {
  const warmth = Math.max(0, Math.min(1, (mean + swing - 9) / 9)) * (mean > 26 ? 0.85 : 1);
  const water = Math.max(0, Math.min(1, (rain - 180) / 520)) * Math.min(1, Math.max(0.3, 1 - (rain - 1700) / 2200));
  return warmth * water * Math.exp(-steep / 420);
}

/** Largest height difference to a neighbouring cell, in metres. */
export function steepness(grid: Grid, elevation: Float32Array, c: number): number {
  let most = 0;
  for (let k = 0; k < grid.degree[c]!; k++) {
    most = Math.max(most, Math.abs(Math.max(0, elevation[grid.nbr[c * 6 + k]!]!) - Math.max(0, elevation[c]!)));
  }
  return most;
}
