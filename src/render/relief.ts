import type { Grid } from "../core/grid";
import { Rng } from "../core/rng";
import { BIOMES } from "../sim/climate";
import type { Planet } from "../sim/planet";
import { RADIUS_KM } from "../sim/scale";
import { drawRivers, type Channels } from "./channels";
import { SlopeNoise } from "./slopenoise";

/** Planet radius in metres; the renderer works in metres throughout. */
export const RADIUS = RADIUS_KM * 1000;
/** Wavelengths in metres, and counts, of the three families of procedural detail: swells, rills and grit. */
const BROADEST = 8800, BROAD = 4, RILL = 2600, RILLS = 6, GRIT = 520, GRITS = 9, COAST_OCTAVES = 8;
const REACH = 1.5, RING = 19, LAKE_EDGE = 0.4, LAKE_WANDER = 1.5, NO_LAKE = -1;
export const FULL_DETAIL = 1;

/** Everything the ground needs, as plain arrays that travel between threads. */
export interface ReliefData {
  seed: string;
  elevation: Float32Array;
  /** 0 on plains to 1 in high, steep mountains; and 0 to 1 for sand seas. */
  rugged: Float32Array;
  dunes: Float32Array;
  /** Positive on land and negative at sea, small where a cell juts out, so that shores run smoothly between cells. */
  side: Float32Array;
  lakeOf: Int16Array;
  lakeLevel: Float32Array;
  channels: Channels;
}

const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (lo: number, hi: number, v: number) => { const t = clamp((v - lo) / (hi - lo)); return t * t * (3 - 2 * t); };

/** The one source of truth for the shape of the ground, identical on the page and in every worker. */
export class Relief {
  /** Results of the last `probe`: ground height and water level in metres, at full and at half resolution. */
  ground = 0; water = 0; coarseGround = 0; coarseWater = 0;
  /** Distance to the nearest river's bank in metres (negative in the channel), and its water level. */
  bank = Infinity; bankLevel = 0;
  /** Signed closeness to the sea or a lake: positive over water, and zero along the shore. */
  shore = 0; coarseShore = 0;
  readonly cell: number;
  private readonly detail: SlopeNoise;
  private readonly coast: SlopeNoise;
  private hint = 0;
  private cached = -1;
  private count = 0;
  private readonly at = new Float64Array(RING * 3);
  private readonly near = new Int32Array(RING);

  constructor(readonly grid: Grid, readonly data: ReliefData) {
    const rng = new Rng(`${data.seed}/relief`);
    this.detail = new SlopeNoise(rng.fork("detail"));
    this.coast = new SlopeNoise(rng.fork("shore"));
    this.cell = Math.sqrt((8 * Math.PI) / Math.sqrt(3) / grid.count);
  }

  heightAt(x: number, y: number, z: number): number { this.probe(x, y, z, FULL_DETAIL); return this.ground; }

  /** What you would stand or float on: the ground, or the water above it. */
  surfaceAt(x: number, y: number, z: number): number { this.probe(x, y, z, FULL_DETAIL); return Math.max(this.ground, this.water); }

  private gather(a: number): void {
    const { nbr, degree, pos } = this.grid, near = this.near;
    this.cached = a;
    let n = 1;
    near[0] = a;
    for (let k = 0; k < degree[a]!; k++) near[n++] = nbr[a * 6 + k]!;
    for (let i = 1, ring = n; i < ring; i++) {
      const b = near[i]!;
      for (let k = 0; k < degree[b]!; k++) {
        const c = nbr[b * 6 + k]!;
        if (!near.subarray(0, n).includes(c)) near[n++] = c;
      }
    }
    this.count = n;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) this.at[i * 3 + k] = pos[near[i]! * 3 + k]!;
  }

  /** True in the sea, a lake or a river. Skips the shape of the ground, so it is several times cheaper than a height. */
  isWater(x: number, y: number, z: number): boolean {
    this.survey(x, y, z, FULL_DETAIL, true);
    return this.shore > 0 || this.bank < 0;
  }

  /** Fills the result fields for a unit vector, leaving out detail finer than `spacing` metres can show. */
  probe(x: number, y: number, z: number, spacing: number, rivers = true): void {
    this.survey(x, y, z, spacing, rivers);
    const { land, sea, side, coarse, fine, rug, flood, level } = this;
    this.relief(x, y, z, spacing, rug, this.dune, side > -0.5);
    this.compose(side + coarse, land, sea, this.half, rug, flood + coarse * LAKE_WANDER, level);
    this.coarseGround = this.ground; this.coarseWater = this.water;
    this.compose(side + fine, land, sea, this.full, rug, flood + fine * LAKE_WANDER, level);
  }

  private land = 0;
  private sea = 0;
  private side = 0;
  private rug = 0;
  private dune = 0;
  private flood = 0;
  private level = 0;
  private fine = 0;
  private coarse = 0;

  /** Blends the cells around a place, and finds its shore and nearest river. */
  private survey(x: number, y: number, z: number, spacing: number, rivers: boolean): void {
    const { data, at, near } = this, a = (this.hint = this.grid.nearest(x, y, z, this.hint));
    if (a !== this.cached) this.gather(a);
    const reach = 1 / (REACH * this.cell) ** 2;
    let land = 0, landW = 0, sea = 0, seaW = 0, side = 0, tightW = 0, rug = 0, dune = 0, all = 0, ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0, lake = NO_LAKE, lakeW = 0, home = 0;
    for (let i = 0; i < this.count; i++) {
      const dx = x - at[i * 3]!, dy = y - at[i * 3 + 1]!, dz = z - at[i * 3 + 2]!, q = 1 - (dx * dx + dy * dy + dz * dz) * reach;
      if (q <= 0) continue;
      const c = near[i]!, w = q * q * q, tight = w * q * q, h = data.elevation[c]!;
      if (i === 0) home = q;
      if (h > 0) {
        const k = q * q;
        land += w * h; landW += w;
        ax += k * dx; ay += k * dy; az += k * dz; bx += k * dx * h; by += k * dy * h; bz += k * dz * h;
      } else { sea += w * h; seaW += w; }
      side += w * data.side[c]!; tightW += tight; all += w; rug += w * data.rugged[c]!; dune += w * data.dunes[c]!;
      const l = data.lakeOf[c]!;
      if (l < 0) continue;
      if (lake === NO_LAKE) lake = l;
      if (l === lake) lakeW += tight;
    }
    land = landW > 0 ? land / landW : 1; sea = seaW > 0 ? sea / seaW : -1;
    side /= all; rug /= all; dune /= all; lakeW /= tightW;
    // The coast wanders, except right at cell centres, where the simulation has already decided what is land.
    const loose = smooth(0, 0.16, 1 - home);
    let fine = 0, coarse = 0;
    if (Math.abs(side) < 0.7 || lakeW > 0.02) {
      let f = RADIUS / 11000, amp = 0.2 * loose;
      for (let o = 0; o < COAST_OCTAVES; o++, f *= 2, amp *= 0.52) {
        const wave = RADIUS / f;
        if (wave < spacing * 2) break;
        const v = this.coast.at(x * f + o * 7.7, y * f, z * f) * amp;
        fine += v;
        if (wave >= spacing * 4) coarse += v;
      }
    }
    // Slope of the smooth land, in metres per metre.
    const steep = landW > 0 ? (-6 * reach) / landW / RADIUS : 0;
    this.tiltX = steep * (bx - land * ax); this.tiltY = steep * (by - land * ay); this.tiltZ = steep * (bz - land * az);
    this.bank = Infinity;
    if (rivers && spacing < 2500 && side > -0.5) this.nearestBank(a, x, y, z);
    this.flood = lake === NO_LAKE ? -1 : lakeW - LAKE_EDGE; this.level = lake === NO_LAKE ? 0 : data.lakeLevel[lake]!;
    this.land = land; this.sea = sea; this.side = side; this.rug = rug; this.dune = dune; this.fine = fine; this.coarse = coarse;
    this.shore = Math.max(-side - fine, this.flood + fine * LAKE_WANDER);
    this.coarseShore = Math.max(-side - coarse, this.flood + coarse * LAKE_WANDER);
  }

  private full = 0;
  private half = 0;
  private tiltX = 0;
  private tiltY = 0;
  private tiltZ = 0;

  /** Broad swells first, then rills that follow the slope they run down, then roughness underfoot. */
  private relief(x: number, y: number, z: number, spacing: number, rug: number, dune: number, dry: boolean): void {
    const noise = this.detail, crest = 0.85 * smooth(0.12, 0.6, rug), gain = 0.4 + 0.06 * rug;
    const height = dry ? 14 + 190 * Math.min(rug, 0.3) + 900 * rug ** 1.6 : 60;
    let { tiltX, tiltY, tiltZ } = this, sum = 0, half = 0, amp = height;
    const octave = (f: number, o: number, ridge: number) => {
      let v = noise.at(x * f + o * 13.1, y * f + o * 3.7, z * f), k = 1;
      if (ridge > 0) {
        const r = Math.sqrt(v * v + 0.006);
        k = 1 - ridge - ridge * 1.9 * (v / r);
        v = v * (1 - ridge) + ridge * (0.42 - 1.9 * r);
      }
      sum += amp * v;
      if (RADIUS / f >= spacing * 4) half += amp * v;
      // Only swells that every level of detail shares may steer the rills.
      if (o >= BROAD - 1) return;
      k *= (amp * f) / RADIUS;
      tiltX += noise.dx * k; tiltY += noise.dy * k; tiltZ += noise.dz * k;
    };
    for (let o = 0; o < BROAD; o++, amp *= gain) {
      const wave = BROADEST / 2 ** o;
      if (wave < spacing * 2) break;
      octave(RADIUS / wave, o, crest);
    }
    const worn = dry ? smooth(0.05, 0.4, rug) : 0;
    if (worn > 0) {
      let depth = 70 + 230 * rug, wave = RILL;
      for (let o = 0; o < RILLS; o++, wave /= 2.1, depth *= 0.46) {
        if (wave < spacing * 2.6) break;
        const f = RADIUS / wave, tx = y * tiltZ - z * tiltY, ty = z * tiltX - x * tiltZ, tz = x * tiltY - y * tiltX, slope = Math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-9;
        const cut = depth * worn * smooth(0.04, 0.45, slope), k = (cut * f * 7.2) / RADIUS;
        const v = cut * noise.rills(x * f + o * 5.3, y * f, z * f + o * 9.1, tx / slope, ty / slope, tz / slope);
        sum += v;
        if (wave >= spacing * 5.2) half += v;
        tiltX += noise.dx * k * 0.6; tiltY += noise.dy * k * 0.6; tiltZ += noise.dz * k * 0.6;
      }
    }
    amp = 5 + 26 * rug;
    for (let o = 0; o < GRITS; o++, amp *= 0.47) {
      const wave = GRIT / 2 ** o;
      if (wave < spacing * 2) break;
      octave(RADIUS / wave, o + BROAD, 0.4 * crest);
    }
    this.full = sum; this.half = half;
    if (dune < 0.02 || spacing > 350) return;
    const g = RADIUS / 1500, bend = noise.at(x * g * 0.4, y * g * 0.4, z * g * 0.4) * 1.3;
    const big = 1 - Math.sqrt(noise.at(x * g + bend, y * g + bend, z * g - bend) ** 2 * 3.4 + 0.0008);
    const small = 1 - Math.sqrt(noise.at(x * g * 5.3 + bend * 2, y * g * 5.3, z * g * 5.3 + bend) ** 2 * 3 + 0.002);
    const sand = dune * (70 * clamp(big, 0) ** 2 + (spacing < 70 ? 9 * clamp(small, 0) : 0) - 25);
    this.full += sand; this.half += spacing * 2 > 350 ? 0 : sand;
  }

  private compose(side: number, land: number, sea: number, detail: number, rug: number, flood: number, level: number): void {
    this.water = 0;
    if (side <= 0) {
      const t = clamp(-side / 0.6), shelf = t * t * (3 - 2 * t);
      const depth = Math.max(0.3 * -sea, -sea - detail);
      this.ground = -(14 * t + (depth + 1) * shelf) - 1e-4;
      return;
    }
    const t = clamp(side / 0.36), rise = t * (0.35 + t * (1.3 - 0.65 * t)), least = land * 0.3 + 0.5;
    let h = land + detail;
    if (h < least) h = least * Math.exp((h - least) / least);
    h = rise * h + 1e-4;
    if (this.bank < Infinity && flood < 0) {
      const wide = Math.min(3000, 160 + 2300 * Math.sqrt(rug) + Math.max(0, h - this.bankLevel) * 1.5), away = clamp(this.bank / wide);
      const lift = away * away * (3 - 2 * away);
      const brink = Math.max(1e-4, this.bankLevel + (this.bank < 0 ? this.bank * 0.09 : Math.min(this.bank * 0.12, 0.9) + this.bank * 0.004));
      h = brink + (h - brink) * lift;
      if (this.bank < 0) this.water = this.bankLevel;
    }
    if (flood > -0.22) {
      const lakeside = clamp(-flood / 0.22);
      if (flood < 0) h = level + 0.05 + 12 * -flood + (h - level - 0.05 - 12 * -flood) * smooth(0, 1, lakeside);
      else h = level - 30 * flood - 60 * flood * flood;
      this.water = level;
    }
    this.ground = h;
  }

  private nearestBank(cell: number, x: number, y: number, z: number): void {
    const { first, segment, point, level, halfWidth } = this.data.channels;
    let best = Infinity;
    for (let k = first[cell]!, end = first[cell + 1]!; k < end; k++) {
      const s = segment[k]!, i = s * 3;
      const ax = point[i]!, ay = point[i + 1]!, az = point[i + 2]!;
      const ex = point[i + 3]! - ax, ey = point[i + 4]! - ay, ez = point[i + 5]! - az, px = x - ax, py = y - ay, pz = z - az;
      const t = clamp((px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez));
      const qx = px - ex * t, qy = py - ey * t, qz = pz - ez * t;
      const wide = halfWidth[s]! + (halfWidth[s + 1]! - halfWidth[s]!) * t, d = Math.sqrt(qx * qx + qy * qy + qz * qz) * RADIUS - wide;
      if (d >= best) continue;
      best = d;
      this.bankLevel = level[s]! + (level[s + 1]! - level[s]!) * t;
    }
    this.bank = best;
  }
}

/** Works out where the ground is rugged, sandy or flooded, then settles the rivers into it. */
export function buildRelief(planet: Planet): ReliefData {
  const { grid, seed, terrain: { elevation }, climate, water } = planet, n = grid.count;
  const steep = new Float32Array(n), rugged = new Float32Array(n), dunes = new Float32Array(n);
  const mean = (f: Float32Array, c: number) => {
    let sum = f[c]!;
    for (let k = 0; k < grid.degree[c]!; k++) sum += f[grid.nbr[c * 6 + k]!]!;
    return sum / (grid.degree[c]! + 1);
  };
  const cellM = Math.sqrt((8 * Math.PI) / Math.sqrt(3) / n) * RADIUS, desert = BIOMES.indexOf("desert"), cold = BIOMES.indexOf("cold desert");
  for (let c = 0; c < n; c++) {
    if (elevation[c]! <= 0) continue;
    let most = 0;
    for (let k = 0; k < grid.degree[c]!; k++) most = Math.max(most, Math.abs(Math.max(0, elevation[grid.nbr[c * 6 + k]!]!) - elevation[c]!));
    const slope = most * (9400 / cellM);
    steep[c] = clamp(0.75 * smooth(40, 620, slope) + 0.45 * smooth(700, 3200, elevation[c]!));
  }
  for (let c = 0; c < n; c++) {
    if (elevation[c]! <= 0) continue;
    rugged[c] = mean(steep, c);
    const b = climate.biome[c]!;
    dunes[c] = (b === desert ? 1 : b === cold ? 0.35 : 0) * (1 - smooth(0.12, 0.35, rugged[c]!));
  }
  for (let pass = 0; pass < 2; pass++) dunes.set(dunes.map((_, c) => mean(dunes, c)));

  const lakeOf = new Int16Array(n).fill(NO_LAKE), levels: number[] = [], isLake = (c: number) => water.lake[c]! > 0;
  for (let c = 0; c < n; c++) {
    if (!isLake(c) || lakeOf[c]! >= 0) continue;
    const id = levels.length, stack = [c], level = water.filled[c]!, cells: number[] = [];
    let clash = false;
    lakeOf[c] = id;
    while (stack.length) {
      const at = stack.pop()!;
      cells.push(at);
      for (let k = 0; k < grid.degree[at]!; k++) {
        const m = grid.nbr[at * 6 + k]!;
        if (lakeOf[m]! >= 0 && lakeOf[m] !== id) clash = true;
        if (!isLake(m) || lakeOf[m]! >= 0 || Math.abs(water.filled[m]! - level) > 3) continue;
        lakeOf[m] = id;
        stack.push(m);
      }
    }
    // Two lakes at different levels cannot share a shore, so the later one drains away.
    if (clash) for (const at of cells) lakeOf[at] = NO_LAKE;
    levels.push(level);
  }
  const side = Float32Array.from(elevation, (h) => (h > 0 ? 1 : -1)), wide = side.slice(), next = side.slice();
  for (let pass = 0; pass < 2; pass++) { for (let c = 0; c < n; c++) next[c] = mean(wide, c); wide.set(next); }
  const reach = (REACH * cellM) / RADIUS;
  for (let pass = 0; pass < 12; pass++) for (let c = 0; c < n; c++) {
    const sign = elevation[c]! > 0 ? 1 : -1;
    let others = 0;
    for (let k = 0; k < grid.degree[c]!; k++) {
      const m = grid.nbr[c * 6 + k]!, d = 2 - 2 * grid.dot(m, grid.pos[c * 3]!, grid.pos[c * 3 + 1]!, grid.pos[c * 3 + 2]!);
      others += side[m]! * Math.max(0, 1 - d / reach ** 2) ** 3;
    }
    side[c] = sign * Math.min(2, Math.max(sign * wide[c]!, 0.12 - sign * others));
  }
  const empty: Channels = { point: new Float64Array(0), level: new Float32Array(0), halfWidth: new Float32Array(0), flow: new Float32Array(0), river: new Int32Array(0), first: new Uint32Array(n + 1), segment: new Uint32Array(0) };
  const data: ReliefData = { seed, elevation, rugged, dunes, side, lakeOf, lakeLevel: Float32Array.from(levels), channels: empty };
  return { ...data, channels: drawRivers(planet, new Relief(grid, data)) };
}

/** Ground height in metres above sea level for a unit vector; negative on the sea floor. */
export function createHeightAt(planet: Planet, data = buildRelief(planet)): (v: ArrayLike<number>) => number {
  const relief = new Relief(planet.grid, data);
  return (v) => relief.heightAt(v[0]!, v[1]!, v[2]!);
}
