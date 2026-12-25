import { onFace, patchSize, toFace } from "./cube";
import type { Lines } from "./channels";
import { RADIUS, type Relief } from "./relief";
import type { Works } from "./works";

/** Quads along a patch edge (even, so a parent's vertices are a subset of its children's) and texels along its map of rivers and roads and its map of towns. */
export const QUADS = 48, MASK = 128, PLOTS = 64;
export const VERTS = QUADS + 1, TEXELS_PER_VERTEX = 3;
/** Half the width of a road, in metres. */
const ROAD = 2.6;
const PAD = 2, ROW = VERTS + PAD * 2;

export interface PatchKey { face: number; level: number; i: number; j: number }

export interface PatchData {
  /** Middle of the patch in planet space, in metres; vertices are stored relative to it. */
  centre: [number, number, number];
  radius: number;
  low: number;
  high: number;
  /** True where all of it lies under deep open water, whose surface needs no finer mesh. */
  open: boolean;
  /** RGBA32UI texels, `VERTS * TEXELS_PER_VERTEX` wide: position and normal, morph offset and normal, then shore, height and hollowness. */
  vertices: Uint32Array<ArrayBuffer>;
  /** RGBA: coverage by rivers and by roads, and when the road opened and closed. Null where there is neither. */
  mask: Uint8Array<ArrayBuffer> | null;
  /** RGBA: low and high byte of the numbers of the two nearest towns, or null in the wilds. */
  plots: Uint8Array<ArrayBuffer> | null;
}

export const vertexSpacing = (level: number) => patchSize(level) / QUADS;

const dirs = new Float64Array(ROW * ROW * 3);
const fine = new Float64Array(ROW * ROW), coarse = new Float64Array(ROW * ROW), wetFine = new Float64Array(ROW * ROW), wetCoarse = new Float64Array(ROW * ROW);
const shoreFine = new Float64Array(ROW * ROW), shoreCoarse = new Float64Array(ROW * ROW);
const surface = new Float64Array(ROW * ROW * 3), rough = new Float64Array(ROW * ROW * 3);
const normals = new Float64Array(VERTS * VERTS * 3), roughNormals = new Float64Array(VERTS * VERTS * 3);

const snorm = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 32767) & 0xffff;
/** Octahedral encoding, matching GLSL's unpackSnorm2x16. */
function packNormal(x: number, y: number, z: number): number {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z), a = x / l, b = y / l;
  const u = z >= 0 ? a : (1 - Math.abs(b)) * (a >= 0 ? 1 : -1), v = z >= 0 ? b : (1 - Math.abs(a)) * (b >= 0 ? 1 : -1);
  return (snorm(u) | (snorm(v) << 16)) >>> 0;
}

/** Normal of the grid of points `at`, by central differences `step` samples wide. */
function normalAt(at: Float64Array, row: number, col: number, step: number, out: Float64Array, o: number): void {
  const e = (row * ROW + col + step) * 3, w = (row * ROW + col - step) * 3, n = ((row + step) * ROW + col) * 3, s = ((row - step) * ROW + col) * 3;
  const ax = at[e]! - at[w]!, ay = at[e + 1]! - at[w + 1]!, az = at[e + 2]! - at[w + 2]!;
  const bx = at[n]! - at[s]!, by = at[n + 1]! - at[s + 1]!, bz = at[n + 2]! - at[s + 2]!;
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.sqrt(x * x + y * y + z * z);
  out[o] = x / l; out[o + 1] = y / l; out[o + 2] = z / l;
}

/** Builds one terrain patch along with the shape its parent has there, so the two can melt into each other. */
export function buildPatch(relief: Relief, works: Works, { face, level, i, j }: PatchKey): PatchData {
  const span = 2 / 2 ** level, u0 = -1 + i * span, v0 = -1 + j * span, step = span / QUADS, spacing = vertexSpacing(level);
  const mid = onFace(face, u0 + span / 2, v0 + span / 2);
  let low = Infinity, high = -Infinity, open = true;
  for (let r = 0, k = 0; r < ROW; r++) for (let c = 0; c < ROW; c++, k++) {
    onFace(face, u0 + (c - PAD) * step, v0 + (r - PAD) * step, dirs, k * 3);
    relief.probe(dirs[k * 3]!, dirs[k * 3 + 1]!, dirs[k * 3 + 2]!, spacing);
    fine[k] = relief.ground; coarse[k] = relief.coarseGround;
    wetFine[k] = relief.water - relief.ground; wetCoarse[k] = relief.coarseWater - relief.coarseGround;
    shoreFine[k] = relief.shore; shoreCoarse[k] = relief.coarseShore;
    open &&= wetFine[k]! > 30;
    const top = Math.max(relief.ground, relief.water);
    low = Math.min(low, top); high = Math.max(high, top);
    for (let a = 0; a < 3; a++) {
      surface[k * 3 + a] = dirs[k * 3 + a]! * (RADIUS + relief.ground);
      rough[k * 3 + a] = dirs[k * 3 + a]! * (RADIUS + relief.coarseGround);
    }
  }
  const base = RADIUS + (low + high) / 2, centre: [number, number, number] = [mid[0]! * base, mid[1]! * base, mid[2]! * base];
  for (let r = 0; r < VERTS; r++) for (let c = 0; c < VERTS; c++) {
    normalAt(surface, r + PAD, c + PAD, 1, normals, (r * VERTS + c) * 3);
    if (r % 2 === 0 && c % 2 === 0) normalAt(rough, r + PAD, c + PAD, 2, roughNormals, (r * VERTS + c) * 3);
  }

  const width = VERTS * TEXELS_PER_VERTEX, vertices = new Uint32Array(width * VERTS * 4), floats = new Float32Array(vertices.buffer);
  const topOf = (k: number, h: Float64Array, wet: Float64Array, a: number) => dirs[k * 3 + a]! * (RADIUS + h[k]! + Math.max(0, wet[k]!)) - centre[a]!;
  let radius = 0;
  for (let r = 0; r < VERTS; r++) for (let c = 0; c < VERTS; c++) {
    const k = (r + PAD) * ROW + c + PAD, v = r * VERTS + c, o = (r * width + c) * 4, o1 = o + VERTS * 4, o2 = o1 + VERTS * 4;
    // A parent draws the diagonal from its south-west to its north-east corner, so odd vertices sit on that line.
    const dr = r % 2, dc = c % 2, ka = k - dr * ROW - dc, kb = k + dr * ROW + dc, va = (v - dr * VERTS - dc) * 3, vb = (v + dr * VERTS + dc) * 3;
    let reach = 0;
    for (let a = 0; a < 3; a++) {
      const p = topOf(k, fine, wetFine, a);
      floats[o + a] = p;
      floats[o1 + a] = (topOf(ka, coarse, wetCoarse, a) + topOf(kb, coarse, wetCoarse, a)) / 2 - p;
      reach += p * p;
    }
    radius = Math.max(radius, reach);
    vertices[o + 3] = packNormal(normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!);
    vertices[o1 + 3] = packNormal(roughNormals[va]! + roughNormals[vb]!, roughNormals[va + 1]! + roughNormals[vb + 1]!, roughNormals[va + 2]! + roughNormals[vb + 2]!);
    floats[o2] = shoreFine[k]!;
    floats[o2 + 1] = (shoreCoarse[ka]! + shoreCoarse[kb]!) / 2;
    floats[o2 + 2] = fine[k]!;
    // Hollows and crests, in units of the vertex spacing.
    floats[o2 + 3] = (fine[k - 2]! + fine[k + 2]! + fine[k - 2 * ROW]! + fine[k + 2 * ROW]! - 4 * fine[k]!) / spacing;
  }
  return { centre, radius: Math.sqrt(radius), low, high, open, vertices, mask: paintLines(relief, works, face, level, u0, v0, span, mid), plots: findTowns(relief, works, face, u0, v0, span) };
}

/** Draws the rivers and roads of a patch as soft lines, never thinner than a texel but fainter instead, so they shine from orbit. */
function paintLines(relief: Relief, works: Works, face: number, level: number, u0: number, v0: number, span: number, mid: ArrayLike<number>): Uint8Array<ArrayBuffer> | null {
  const { channels } = relief.data, { roads, opened, closed } = works, texel = patchSize(level) / (MASK - 1), reach = patchSize(level) / RADIUS + 0.004, cos = Math.cos(Math.min(Math.PI, reach));
  let mask: Uint8Array<ArrayBuffer> | null = null;
  const stroke = ({ point, run }: Lines, s: number, halfWidth: number, dab: (mask: Uint8Array, texel: number, ink: number) => void) => {
    if (run[s] !== run[s + 1]) return;
    const x = point[s * 3]!, y = point[s * 3 + 1]!, z = point[s * 3 + 2]!;
    if (x * mid[0]! + y * mid[1]! + z * mid[2]! < cos) return;
    const wide = halfWidth / texel, half = Math.max(0.62, wide), ink = Math.min(1, wide / 0.62) ** 0.36, pad = half + 1.5;
    if (ink < 0.16) return;
    const a = toFace(face, x, y, z), b = toFace(face, point[s * 3 + 3]!, point[s * 3 + 4]!, point[s * 3 + 5]!);
    const ax = ((a[0] - u0) / span) * (MASK - 1), ay = ((a[1] - v0) / span) * (MASK - 1), bx = ((b[0] - u0) / span) * (MASK - 1), by = ((b[1] - v0) / span) * (MASK - 1);
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx) - pad)), x1 = Math.min(MASK - 1, Math.floor(Math.max(ax, bx) + pad));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by) - pad)), y1 = Math.min(MASK - 1, Math.floor(Math.max(ay, by) + pad));
    if (!(x0 <= x1 && y0 <= y1)) return;
    mask ??= new Uint8Array(MASK * MASK * 4);
    const ex = bx - ax, ey = by - ay, len = ex * ex + ey * ey || 1e-9;
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / len)), d = Math.hypot(px - ax - ex * t, py - ay - ey * t);
      if (d < pad) dab(mask, (py * MASK + px) * 4, Math.max(0, Math.min(1, half + 0.5 - d)) * ink * 255);
    }
  };
  const river = (s: number) => stroke(channels, s, channels.halfWidth[s]!, (m, k, ink) => { m[k] = Math.max(m[k]!, ink); });
  // Texels just beside a road learn its dates too, so that blending never mixes in a road that was always there.
  const road = (s: number) => stroke(roads, s, ROAD, (m, k, ink) => { if (ink > m[k + 1]! || m[k + 2] === 0) { m[k + 1] = ink; m[k + 2] = opened[roads.run[s]!]!; m[k + 3] = closed[roads.run[s]!]!; } });
  if (level < 6) {
    for (let s = 0; s + 1 < channels.run.length; s++) river(s);
    return mask;
  }
  const { grid } = relief, stack = [grid.nearest(mid[0]!, mid[1]!, mid[2]!)], visited = new Set(stack), near = Math.cos(reach + relief.cell);
  for (let n = 0; n < stack.length; n++) {
    const c = stack[n]!;
    for (let k = 0; k < grid.degree[c]!; k++) {
      const m = grid.nbr[c * 6 + k]!;
      if (visited.has(m) || grid.dot(m, mid[0]!, mid[1]!, mid[2]!) < near) continue;
      visited.add(m); stack.push(m);
    }
  }
  const crossing = ({ first, segment }: Lines) => new Set(stack.flatMap((c) => [...segment.subarray(first[c]!, first[c + 1]!)]));
  crossing(channels).forEach(river);
  [...crossing(roads)].sort((a, b) => a - b).forEach(road);
  return mask;
}

/** Numbers of the two nearest towns, plus one, at each spot of a patch; or null where no town was ever near. Two, because the nearest may lie in ruins while the next still ploughs. */
function findTowns({ grid }: Relief, { site, first, near }: Works, face: number, u0: number, v0: number, span: number): Uint8Array<ArrayBuffer> | null {
  if (site.length === 0) return null;
  const plots = new Uint8Array(PLOTS * PLOTS * 4);
  let found = false, hint = -1;
  for (let j = 0, k = 0; j < PLOTS; j++) for (let i = 0; i < PLOTS; i++, k += 4) {
    const [x, y, z] = onFace(face, u0 + ((i + 0.5) / PLOTS) * span, v0 + ((j + 0.5) / PLOTS) * span) as [number, number, number];
    hint = grid.nearest(x, y, z, hint);
    let best = -1, most = -1, next = -1, more = -1;
    for (let n = first[hint]!; n < first[hint + 1]!; n++) {
      const t = near[n]!, d = x * site[t * 3]! + y * site[t * 3 + 1]! + z * site[t * 3 + 2]!;
      if (d > most) { more = most; next = best; most = d; best = t; } else if (d > more) { more = d; next = t; }
    }
    if (best < 0) continue;
    found = true;
    plots.set([(best + 1) & 255, (best + 1) >> 8, (next + 1) & 255, (next + 1) >> 8], k);
  }
  return found ? plots : null;
}
