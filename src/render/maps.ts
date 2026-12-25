import { Rng } from "../core/rng";
import { BIOMES, type Biome, type Climate } from "../sim/climate";
import type { Relief } from "./relief";

export const MAP = 512, VOLUME = 64;

/** Bare reflectance (linear RGB) and tree cover of each biome. */
export const LOOKS: Record<Biome, readonly [number, number, number, number]> = {
  ocean: [0.2, 0.2, 0.15, 0], ice: [0.27, 0.26, 0.24, 0], tundra: [0.165, 0.15, 0.095, 0.03], boreal: [0.062, 0.088, 0.045, 0.75],
  temperate: [0.088, 0.13, 0.042, 0.55], "temperate rainforest": [0.04, 0.085, 0.034, 0.95], steppe: [0.2, 0.2, 0.082, 0.03],
  mediterranean: [0.15, 0.155, 0.062, 0.26], desert: [0.54, 0.415, 0.21, 0], "cold desert": [0.36, 0.305, 0.2, 0.01],
  savanna: [0.24, 0.215, 0.075, 0.14], "monsoon forest": [0.07, 0.118, 0.036, 0.8], rainforest: [0.03, 0.078, 0.022, 1], alpine: [0.2, 0.185, 0.145, 0.04],
};

/** Smoothly blended per-place conditions, for painting the ground and planting it. */
export class Places {
  /** Reflectance and tree cover; then sea-level temperature, seasonal swing (both in degrees C), rain in mm and eastward wind in [-1, 1]. */
  readonly look = [0, 0, 0, 0];
  warmth = 0; swing = 0; rain = 0; wind = 0;
  /** Nearest cell to the last place visited. */
  hint = 0;
  private readonly looks: Float32Array;

  constructor(private readonly relief: Relief, private readonly climate: Climate) {
    this.looks = Float32Array.from(BIOMES.flatMap((b) => LOOKS[b]));
  }

  visit(x: number, y: number, z: number): void {
    const { relief: { grid, cell, data: { elevation } }, climate, looks, look } = this, a = (this.hint = grid.nearest(x, y, z, this.hint));
    const reach = 1 / (1.9 * cell) ** 2;
    let all = 0, land = 0;
    look.fill(0); this.warmth = this.swing = this.rain = this.wind = 0;
    const add = (c: number) => {
      const q = 1 - (2 - 2 * grid.dot(c, x, y, z)) * reach;
      if (q <= 0) return;
      const w = q * q, h = elevation[c]!;
      all += w;
      this.warmth += w * (climate.temperature[c]! + 0.006 * Math.max(0, h)); this.swing += w * climate.seasonality[c]!; this.rain += w * climate.rain[c]!; this.wind += w * climate.windEast[c]!;
      if (h <= 0) return;
      land += w;
      for (let k = 0; k < 4; k++) look[k]! += w * looks[climate.biome[c]! * 4 + k]!;
    };
    add(a);
    for (let k = 0; k < grid.degree[a]!; k++) add(grid.nbr[a * 6 + k]!);
    this.warmth /= all; this.swing /= all; this.rain /= all; this.wind /= all;
    for (let k = 0; k < 4; k++) look[k] = land > 0 ? look[k]! / land : LOOKS.ocean[k]!;
  }
}

/** Direction of a texel, following the cube map layout of OpenGL. */
function texelRay(face: number, s: number, t: number): [number, number, number] {
  const rays: [number, number, number][] = [[1, -t, -s], [-1, -t, s], [s, 1, t], [s, -1, -t], [s, -t, 1], [-s, -t, -1]];
  const [x, y, z] = rays[face]!, l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

export interface FaceMaps { ground: Uint8Array<ArrayBuffer>; climate: Uint8Array<ArrayBuffer>; cells: Uint8Array<ArrayBuffer> }

/** One cube face of ground colour (as square roots) with tree cover, of climate, and of the nearest cell's number in base 256. */
export function paintFace(places: Places, face: number): FaceMaps {
  const ground = new Uint8Array(MAP * MAP * 4), climate = new Uint8Array(MAP * MAP * 4), cells = new Uint8Array(MAP * MAP * 4);
  for (let j = 0, o = 0; j < MAP; j++) for (let i = 0; i < MAP; i++, o += 4) {
    places.visit(...texelRay(face, ((i + 0.5) / MAP) * 2 - 1, ((j + 0.5) / MAP) * 2 - 1));
    const { look, warmth, swing, rain, wind, hint } = places;
    cells.set([hint & 255, (hint >> 8) & 255, hint >> 16, 255], o);
    ground.set([Math.sqrt(look[0]!) * 255, Math.sqrt(look[1]!) * 255, Math.sqrt(look[2]!) * 255, look[3]! * 255], o);
    climate.set([Math.max(0, Math.min(255, ((warmth + 60) / 120) * 255)), (swing / 40) * 255, (wind * 0.5 + 0.5) * 255, (rain / (rain + 700)) * 255], o);
  }
  return { ground, climate, cells };
}

/** A cube of noise that repeats seamlessly: three independent cloudy channels and one of rounded cells. */
export function paintVolume(seed: string): Uint8Array<ArrayBuffer> {
  const rng = new Rng(`${seed}/volume`), out = new Uint8Array(VOLUME ** 3 * 4);
  const cloudy = Array.from({ length: 3 }, () => {
    const layers = [8, 16, 32].map((n) => ({ n, grads: Array.from({ length: n ** 3 }, () => rng.unitVector()) }));
    return (x: number, y: number, z: number) => layers.reduce((sum, { n, grads }, o) => {
      const fx = (x * n) / VOLUME, fy = (y * n) / VOLUME, fz = (z * n) / VOLUME, X = Math.floor(fx), Y = Math.floor(fy), Z = Math.floor(fz);
      const u = fx - X, v = fy - Y, w = fz - Z, fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), fu = fade(u), fv = fade(v), fw = fade(w);
      let value = 0;
      for (let k = 0; k < 8; k++) {
        const a = k & 1, b = (k >> 1) & 1, c = k >> 2, g = grads[(((Z + c) % n) * n + ((Y + b) % n)) * n + ((X + a) % n)]!;
        value += (g[0] * (u - a) + g[1] * (v - b) + g[2] * (w - c)) * (a ? fu : 1 - fu) * (b ? fv : 1 - fv) * (c ? fw : 1 - fw);
      }
      return sum + value * 0.5 ** o;
    }, 0);
  });
  const cells = [6, 13].map((n) => ({ n, seeds: Array.from({ length: n ** 3 }, () => [rng.next(), rng.next(), rng.next()] as const) }));
  const rounded = (x: number, y: number, z: number) => cells.reduce((sum, { n, seeds }, o) => {
    const fx = (x * n) / VOLUME, fy = (y * n) / VOLUME, fz = (z * n) / VOLUME, X = Math.floor(fx), Y = Math.floor(fy), Z = Math.floor(fz);
    let best = 9;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
      const s = seeds[(((Z + c + n) % n) * n + ((Y + b + n) % n)) * n + ((X + a + n) % n)]!;
      best = Math.min(best, (X + a + s[0] - fx) ** 2 + (Y + b + s[1] - fy) ** 2 + (Z + c + s[2] - fz) ** 2);
    }
    return sum + (1 - Math.sqrt(best)) * (o ? 0.4 : 0.6);
  }, 0);
  for (let z = 0, o = 0; z < VOLUME; z++) for (let y = 0; y < VOLUME; y++) for (let x = 0; x < VOLUME; x++, o += 4) {
    for (let k = 0; k < 3; k++) out[o + k] = Math.max(0, Math.min(255, 127.5 + 150 * cloudy[k]!(x, y, z)));
    out[o + 3] = Math.max(0, Math.min(255, 255 * rounded(x, y, z)));
  }
  return out;
}
