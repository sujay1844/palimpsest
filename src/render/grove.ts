import { Rng } from "../core/rng";
import { onFace } from "./cube";
import type { Places } from "./maps";
import type { PatchKey } from "./patch";
import { along, compass, cross, dot, times, unit, type Vec } from "./vec";
import { FULL_DETAIL, RADIUS, type Relief } from "./relief";

/** Quadtree level of a grove, so each is about 770 m across, and candidate trees along its side. */
export const GROVE_LEVEL = 11, SIDE = 116;
export const KINDS = ["conifer", "broadleaf", "palm", "scrub", "grass"] as const;
/** Grass grows in much smaller tiles, only underfoot. */
export const MEADOW_LEVEL = 15, TUFTS = 120;
/** Position relative to the grove, height in metres; then tint, spin, rank in [0, 1) and the slope it stands on. */
export const FLOATS_PER_TREE = 8;

export interface Grove { centre: [number, number, number]; radius: number; kinds: Float32Array<ArrayBuffer>[] }

const smooth = (lo: number, hi: number, v: number) => { const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
const HEIGHTS = { conifer: [11, 24], broadleaf: [8, 19], palm: [16, 34], scrub: [1.2, 3.6], grass: [0.25, 0.8] } as const;
const LATTICE = 48;
/** Packs how far the ground's normal tips east and north, each within 1.5, into one whole number. */
const packSlope = (east: number, north: number) => [east, north].reduce((sum, s) => sum * 256 + Math.round((Math.max(-1.5, Math.min(1.5, s)) / 3 + 0.5) * 255), 0);

/** Covers one small tile in tufts, thick in the wet and thin in the dry. */
export function sowMeadow(relief: Relief, places: Places, { face, level, i, j }: PatchKey): Grove {
  const span = 2 / 2 ** level, u0 = -1 + i * span, v0 = -1 + j * span, rng = new Rng(`${relief.data.seed}/meadow/${face}/${i}/${j}`);
  const mid = onFace(face, u0 + span / 2, v0 + span / 2) as [number, number, number], tufts: number[] = [];
  const base = RADIUS + relief.heightAt(...mid), centre: [number, number, number] = [mid[0] * base, mid[1] * base, mid[2] * base], [lo, hi] = HEIGHTS.grass;
  places.visit(...mid);
  const mean = places.warmth - 0.006 * (base - RADIUS), summer = mean + places.swing;
  const lush = smooth(80, 650, places.rain) * smooth(4, 9, summer) * (1 - 0.55 * places.look[3]!), total = Math.round(TUFTS * TUFTS * (0.06 + 0.94 * lush) * smooth(3, 6, summer) * smooth(40, 160, places.rain));
  const { east, north } = compass(mid), rise = (way: Vec) => (relief.heightAt(...unit(along(mid, way, 1e-5))) - relief.heightAt(...unit(along(mid, way, -1e-5)))) / 20, slope = packSlope(-rise(east), -rise(north));
  let radius = 0;
  for (let n = 0; n < total; n++) {
    const u = rng.next(), v = rng.next(), size = rng.next(), tint = rng.next(), spin = rng.next();
    const [x, y, z] = onFace(face, u0 + u * span, v0 + v * span) as [number, number, number];
    relief.probe(x, y, z, FULL_DETAIL);
    if (relief.water >= relief.ground || relief.bank < 1.5 || relief.shore > -0.008) continue;
    const top = RADIUS + relief.ground - 0.04, px = x * top - centre[0], py = y * top - centre[1], pz = z * top - centre[2];
    radius = Math.max(radius, Math.hypot(px, py, pz));
    tufts.push(px, py, pz, (lo + (hi - lo) * size) * (0.55 + 0.6 * lush), tint, spin * Math.PI * 2, n / total, slope);
  }
  return { centre, radius: radius + 1, kinds: KINDS.map((k) => Float32Array.from(k === "grass" ? tufts : [])) };
}

/** Plants the trees of one tile. They come sorted by rank, so drawing only the first few thins the whole wood evenly. */
export function plantGrove(relief: Relief, places: Places, { face, level, i, j }: PatchKey): Grove {
  const span = 2 / 2 ** level, u0 = -1 + i * span, v0 = -1 + j * span, rng = new Rng(`${relief.data.seed}/grove/${face}/${level}/${i}/${j}`);
  const mid = onFace(face, u0 + span / 2, v0 + span / 2) as [number, number, number], kinds: number[][] = KINDS.map(() => []);
  const ground = new Float32Array((LATTICE + 1) ** 2), metres = (span * Math.PI * RADIUS) / 4 / LATTICE;
  for (let b = 0, k = 0; b <= LATTICE; b++) for (let a = 0; a <= LATTICE; a++, k++) {
    const [x, y, z] = onFace(face, u0 + (a / LATTICE) * span, v0 + (b / LATTICE) * span) as [number, number, number];
    relief.probe(x, y, z, metres);
    ground[k] = Math.max(relief.ground, relief.water) > relief.ground ? -1 : relief.ground;
  }
  const middle = ground[Math.floor(ground.length / 2)]!, base = RADIUS + middle, centre: [number, number, number] = [mid[0] * base, mid[1] * base, mid[2] * base];
  /** Slope of one square of the lattice. */
  const tilt = (a: number, b: number) => {
    const corner = (i: number, j: number) => times(onFace(face, u0 + (i / LATTICE) * span, v0 + (j / LATTICE) * span) as Vec, RADIUS + ground[j * (LATTICE + 1) + i]!), o = corner(a, b);
    const n = cross(along(corner(a + 1, b), o, -1), along(corner(a, b + 1), o, -1)), { east, north } = compass(mid), up = dot(n, mid);
    return packSlope(dot(n, east) / up, dot(n, north) / up);
  };
  const total = SIDE * SIDE, order = Uint32Array.from({ length: total }, (_, k) => k);
  for (let k = total - 1; k > 0; k--) { const m = rng.int(k + 1), t = order[k]!; order[k] = order[m]!; order[m] = t; }
  let radius = 0;
  for (let n = 0; n < total; n++) {
    const k = order[n]!, a = (k % SIDE) + rng.next(), b = Math.floor(k / SIDE) + rng.next(), luck = rng.next(), size = rng.next(), pick = rng.next(), tint = rng.next(), spin = rng.next();
    const [x, y, z] = onFace(face, u0 + (a / SIDE) * span, v0 + (b / SIDE) * span) as [number, number, number];
    const ga = Math.min(LATTICE - 1, Math.floor((a / SIDE) * LATTICE)), gb = Math.min(LATTICE - 1, Math.floor((b / SIDE) * LATTICE)), g = gb * (LATTICE + 1) + ga, h = ground[g]!;
    if (h < 0.01) continue;
    if (n % 16 === 0 || radius === 0) places.visit(x, y, z);
    const [, , , cover] = places.look as [number, number, number, number], mean = places.warmth - 0.006 * h, summer = mean + places.swing;
    const slope = Math.hypot(ground[g + 1]! - h, ground[g + LATTICE + 1]! - h) / metres;
    const clump = 0.5 + 0.5 * Math.sin(x * 21000 + 3 * Math.sin(z * 9000)) * Math.sin(z * 17000 + 2 * Math.sin(y * 13000));
    const scrubby = smooth(0.4, 0.1, cover) * smooth(60, 350, places.rain), wild = Math.min(1, 1.25 * cover ** 0.5) * smooth(6, 10, summer) * (0.4 + 0.6 * smooth(0.5 - cover, 1.1 - cover, clump + 0.25));
    const steep = 1 - smooth(0.7, 1.15, slope), chance = wild * steep, brush = scrubby * 0.16 * clump * steep * smooth(5, 9, summer);
    if (luck > chance + brush) continue;
    relief.probe(x, y, z, FULL_DETAIL);
    if (relief.water >= relief.ground || relief.bank < 5 || relief.shore > -0.01) continue;
    const kind = luck > chance ? 3 : pick < smooth(9, 3, mean) ? 0 : places.rain > 1300 && mean > 19 && tint > 0.86 ? 2 : 1, [lo, hi] = HEIGHTS[KINDS[kind]!];
    const top = RADIUS + relief.ground - 0.15, px = x * top - centre[0], py = y * top - centre[1], pz = z * top - centre[2];
    radius = Math.max(radius, Math.hypot(px, py, pz));
    const stunted = 0.45 + 0.55 * smooth(6, 13, summer);
    kinds[kind]!.push(px, py, pz, (lo + (hi - lo) * size * size) * (kind === 3 ? 1 : stunted), tint, spin * Math.PI * 2, n / total, tilt(ga, gb));
  }
  return { centre, radius: radius + 40, kinds: kinds.map((k) => Float32Array.from(k)) };
}
