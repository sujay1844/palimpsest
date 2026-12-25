import type { Chronicle } from "../core/causes";
import type { Grid } from "../core/grid";
import { Noise } from "../core/noise";
import type { Rng } from "../core/rng";

type Vec3 = [number, number, number];

export interface TectonicFrame { year: number; elevation: Int16Array; plate: Uint8Array }

export interface Tectonics {
  grid: Grid;
  frames: TectonicFrame[];
  elevation: Float32Array;
  plate: Uint8Array;
  continental: Uint8Array;
  /** Crust thickened during the last stretch of the simulation, in km. Young mountains are still rising. */
  recentUplift: Float32Array;
  /** Chronicle entry that best explains the terrain of each cell. */
  cause: Int32Array;
  hotspots: { cell: number; cause: number }[];
}

/** Crust lives in its plate's own frame, on the same grid, and is carried around by the plate's rotation. */
interface Plate {
  spin: Vec3;
  rot: number[];
  has: Uint8Array;
  thick: Float32Array;
  born: Float32Array;
  volcanic: Float32Array;
  recent: Float32Array;
  cause: Int32Array;
  hint: Int32Array;
  record: number;
}

const DT = 3, STEPS = 84, RECENT_MY = 30, END_YEAR = -12_000;
const CONTINENTAL_KM = 20, RIFT_STEPS = [8, 26, 46];

export function simulateTectonics(grid: Grid, rng: Rng, chronicle: Chronicle, origin: number): Tectonics {
  const n = grid.count, p = grid.pos;
  const yearAt = (step: number) => END_YEAR - (STEPS - step) * DT * 1e6;
  const plates = initialPlates(grid, rng.fork("plates"), chronicle, origin, yearAt(0));
  const hotspots = Array.from({ length: 6 }, (_, i) => {
    const cell = grid.nearest(...rng.fork(`hotspot${i}`).unitVector());
    const cause = chronicle.record({
      kind: "hotspot", year: yearAt(0), cell, because: [origin], title: "A mantle plume",
      text: "A column of hot rock rose from deep in the mantle and stayed put while the plates slid over it.",
    });
    return { cell, cause };
  });

  const owner = new Int16Array(n), at = new Int32Array(n), contact = new Int32Array(n), closing = new Float32Array(n);
  const pairs = new Map<number, { hits: number; cause: number }>();
  const frames: TectonicFrame[] = [];
  const riftRng = rng.fork("rifts");

  for (let step = 1; step <= STEPS; step++) {
    const now = step * DT, year = yearAt(step);
    if (RIFT_STEPS.includes(step)) rift(grid, plates, riftRng, chronicle, year);
    for (const plate of plates) plate.rot = multiply(rotation(plate.spin, DT), plate.rot);

    contact.fill(0);
    const gaps: number[] = [], collided = new Map<number, number>();
    for (let c = 0; c < n; c++) {
      let win = -1, winCell = -1, winScore = -Infinity, losers: [number, number][] | undefined;
      for (let i = 0; i < plates.length; i++) {
        const plate = plates[i]!, q = toPlate(grid, plate, c);
        if (!plate.has[q]) continue;
        const thick = plate.thick[q]!;
        const score = thick >= CONTINENTAL_KM ? 1000 + thick : plate.born[q]! / 10 + plate.volcanic[q]! / 1000;
        if (score > winScore) {
          if (win >= 0) (losers ??= []).push([win, winCell]);
          win = i; winCell = q; winScore = score;
        } else (losers ??= []).push([i, q]);
      }
      owner[c] = win; at[c] = winCell;
      if (win < 0) { gaps.push(c); continue; }
      for (const [l, q] of losers ?? []) {
        const loser = plates[l]!, winner = plates[win]!;
        const upper = winner.thick[winCell]! >= CONTINENTAL_KM, lower = loser.thick[q]! >= CONTINENTAL_KM;
        loser.has[q] = 0;
        const style = upper && lower ? 2 : 1, key = pairKey(win, l) * 3 + style;
        const pair = pairs.get(key) ?? { hits: 0, cause: -1 };
        pairs.set(key, pair);
        pair.hits++;
        if (style === 2) {
          winner.thick[winCell] = Math.min(68, winner.thick[winCell]! + loser.thick[q]! * 0.12);
          collided.set(pairKey(win, l), (collided.get(pairKey(win, l)) ?? 0) + 1);
        }
        if (pair.hits > 45 && pair.cause < 0) pair.cause = recordBoundary(chronicle, style, winner, loser, year, c);
        contact[c] = key;
        closing[c] = Math.min(1, slip(winner, loser, position(grid, c)) / 0.007);
      }
    }

    fillGaps(grid, plates, owner, at, gaps, now);
    raiseMargins(grid, plates, owner, at, contact, closing, pairs);

    for (const spot of hotspots) {
      const plate = plates[owner[spot.cell]!]!, q = at[spot.cell]!;
      plate.volcanic[q] = Math.min(6800, plate.volcanic[q]! + 5200);
      plate.cause[q] = spot.cause;
      for (let k = 0; k < grid.degree[q]!; k++) {
        const m = grid.nbr[q * 6 + k]!;
        plate.volcanic[m] = Math.min(4200, plate.volcanic[m]! + 1500);
      }
    }
    for (const plate of plates) weather(plate);
    // Colliding continents lock together: each drags the other's rotation toward its own.
    for (const [key, hits] of collided) {
      const a = plates[key >> 8]!, b = plates[key & 255]!, grip = Math.min(0.3, hits / 250);
      const mean = a.spin.map((v, i) => (v + b.spin[i]!) / 2);
      a.spin = a.spin.map((v, i) => v + (mean[i]! - v) * grip) as Vec3;
      b.spin = b.spin.map((v, i) => v + (mean[i]! - v) * grip) as Vec3;
    }
    frames.push(snapshot(plates, owner, at, now, year));
  }

  const elevation = new Float32Array(n), continental = new Uint8Array(n);
  const recentUplift = new Float32Array(n), cause = new Int32Array(n);
  for (let c = 0; c < n; c++) {
    const plate = plates[owner[c]!]!, q = at[c]!;
    elevation[c] = crustHeight(plate, q, STEPS * DT);
    continental[c] = plate.thick[q]! >= CONTINENTAL_KM ? 1 : 0;
    recentUplift[c] = plate.recent[q]!;
    cause[c] = plate.cause[q]!;
  }
  return { grid, frames, elevation, plate: Uint8Array.from(owner), continental, recentUplift, cause, hotspots };

  function toPlate(g: Grid, plate: Plate, c: number): number {
    const x = p[c * 3]!, y = p[c * 3 + 1]!, z = p[c * 3 + 2]!, r = plate.rot;
    return (plate.hint[c] = g.nearest(
      r[0]! * x + r[3]! * y + r[6]! * z, r[1]! * x + r[4]! * y + r[7]! * z, r[2]! * x + r[5]! * y + r[8]! * z,
      plate.hint[c]!,
    ));
  }
}

function initialPlates(grid: Grid, rng: Rng, chronicle: Chronicle, origin: number, year: number): Plate[] {
  const n = grid.count, count = 9 + rng.int(4), noise = new Noise(rng.fork("continents"));
  const owner = new Int16Array(n).fill(-1), growth = Array.from({ length: count }, () => rng.range(0.35, 1));
  const fronts: number[][] = Array.from({ length: count }, (_, i) => {
    let cell = rng.int(n);
    while (owner[cell]! >= 0) cell = rng.int(n);
    owner[cell] = i;
    return [cell];
  });
  for (let left = n - count; left > 0;) {
    fronts.forEach((front, i) => {
      for (let tries = Math.ceil(front.length * growth[i]! * 0.5); tries > 0 && front.length > 0; tries--) {
        const slot = rng.int(front.length), c = front[slot]!;
        const open = Array.from(neighbours(grid, c)).filter((m) => owner[m]! < 0);
        if (open.length === 0) { front[slot] = front[front.length - 1]!; front.pop(); continue; }
        const next = rng.pick(open);
        owner[next] = i; front.push(next); left--;
      }
    });
  }

  // One rough supercontinent: noise biased toward a single hemisphere, thresholded to a third of the surface.
  const heart = rng.unitVector(), field = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const [x, y, z] = position(grid, c);
    field[c] = noise.fbm(x * 1.7, y * 1.7, z * 1.7, 5) + 0.28 * grid.dot(c, ...heart);
  }
  const cut = Float32Array.from(field).sort()[Math.floor(n * 0.66)]!;
  return Array.from({ length: count }, (_, i) => {
    const axis = rng.unitVector(), speed = rng.range(0.004, 0.011), cell = fronts[i]![0] ?? owner.indexOf(i);
    const record = chronicle.record({
      kind: "plate", year, cell, because: [origin], title: `Plate ${String.fromCharCode(65 + i)}`,
      text: "The cooling crust cracked into rigid plates, and slow currents beneath set this one moving.",
    });
    const plate = emptyPlate(n, axis.map((v) => v * speed) as Vec3, record);
    for (let c = 0; c < n; c++) {
      if (owner[c] !== i) continue;
      plate.has[c] = 1;
      plate.thick[c] = field[c]! > cut ? 31 + Math.min(7, (field[c]! - cut) * 22) : 7;
      plate.born[c] = -rng.range(20, 70);
    }
    return plate;
  });
}

function emptyPlate(n: number, spin: Vec3, record: number): Plate {
  return {
    spin, record, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], has: new Uint8Array(n), thick: new Float32Array(n),
    born: new Float32Array(n), volcanic: new Float32Array(n), recent: new Float32Array(n),
    cause: new Int32Array(n).fill(record), hint: new Int32Array(n).fill(-1),
  };
}

/** Tears the plate carrying the most continent in two along a wandering great circle through its heart. */
function rift(grid: Grid, plates: Plate[], rng: Rng, chronicle: Chronicle, year: number): void {
  const land = plates.map((q) => q.thick.reduce((s, t, c) => s + (q.has[c] && t >= CONTINENTAL_KM ? 1 : 0), 0));
  const parent = plates[land.indexOf(Math.max(...land))]!, noise = new Noise(rng.fork(`line${year}`));
  const centre: Vec3 = [0, 0, 0];
  for (let c = 0; c < grid.count; c++) {
    if (!parent.has[c] || parent.thick[c]! < CONTINENTAL_KM) continue;
    position(grid, c).forEach((v, i) => { centre[i]! += v; });
  }
  const mid = normalize(centre), normal = normalize(cross(mid, rng.unitVector())), along = cross(normal, mid);
  const record = chronicle.record({
    kind: "rift", year, because: [parent.record], title: "A continent torn apart",
    cell: grid.nearest(...transform(parent.rot, mid)),
    text: "Heat trapped beneath the continent domed it upward until it split, and a new ocean opened in the wound.",
  });
  const child = emptyPlate(grid.count, [0, 0, 0], record);
  child.rot = [...parent.rot];
  for (let c = 0; c < grid.count; c++) {
    const [x, y, z] = position(grid, c);
    if (!parent.has[c] || grid.dot(c, ...normal) + 0.22 * noise.fbm(x * 2.5, y * 2.5, z * 2.5, 5) < 0) continue;
    child.has[c] = 1; parent.has[c] = 0;
    child.thick[c] = parent.thick[c]!; child.born[c] = parent.born[c]!;
    child.volcanic[c] = parent.volcanic[c]!; child.recent[c] = parent.recent[c]!;
    child.cause[c] = parent.cause[c] === parent.record ? record : parent.cause[c]!;
  }
  // Turning about the axis lying along the tear moves the halves directly apart.
  const axis = transform(parent.rot, along), push = rng.range(0.004, 0.007), base = parent.spin;
  const facing = dot(cross(along, mid), normal) > 0 ? 1 : -1;
  child.spin = base.map((v, i) => v * 0.5 + axis[i]! * push * facing) as Vec3;
  parent.spin = base.map((v, i) => v * 0.5 - axis[i]! * push * facing) as Vec3;
  plates.push(child);
}

function recordBoundary(chronicle: Chronicle, style: number, winner: Plate, loser: Plate, year: number, cell: number): number {
  const [first, second] = winner.record > loser.record ? [winner, loser] : [loser, winner];
  const because = [first.record, second.record];
  if (style === 1) {
    return chronicle.record({
      kind: "collision", year, cell, because, title: "An ocean floor going under",
      text: "Old, cold seabed sank beneath its neighbour, and the melt it released fed a line of volcanoes.",
    });
  }
  const crash = chronicle.record({
    kind: "collision", year, cell, because, title: "Two continents colliding",
    text: "The sea between two continents closed. Neither would sink, so the crust crumpled.",
  });
  return chronicle.record({
    kind: "range", year, cell, because: [crash], title: "A mountain range",
    text: "Rock folded and stacked along the seam until it stood kilometres high.",
  });
}

/** Hairline cracks are stretched crust; anything wider is new ocean floor welling up at a ridge. */
function fillGaps(grid: Grid, plates: Plate[], owner: Int16Array, at: Int32Array, gaps: number[], now: number): void {
  let open = gaps;
  while (open.length > 0) {
    const filled: [number, number, number, number][] = [];
    for (const c of open) {
      const near = neighbours(grid, c).filter((m) => owner[m]! >= 0);
      if (near.length === 0) continue;
      const thickest = near.reduce((a, b) => (plates[owner[b]!]!.thick[at[b]!]! > plates[owner[a]!]!.thick[at[a]!]! ? b : a));
      const stretched = near.length >= 4;
      const mean = (f: "thick" | "born") => near.reduce((s, m) => s + plates[owner[m]!]![f][at[m]!]!, 0) / near.length;
      filled.push([c, owner[thickest]!, stretched ? mean("thick") * 0.95 : 7, stretched ? mean("born") : now]);
    }
    for (const [c, o, thick, born] of filled) {
      const plate = plates[o]!, r = plate.rot, [x, y, z] = position(grid, c);
      const q = grid.nearest(
        r[0]! * x + r[3]! * y + r[6]! * z, r[1]! * x + r[4]! * y + r[7]! * z, r[2]! * x + r[5]! * y + r[8]! * z);
      owner[c] = o; at[c] = q;
      if (plate.has[q]) continue;
      plate.has[q] = 1; plate.thick[q] = thick; plate.born[q] = born;
      plate.volcanic[q] = 0; plate.recent[q] = 0; plate.cause[q] = plate.record;
    }
    open = open.filter((c) => owner[c]! < 0);
  }
}

/** Builds mountains inland of every convergent boundary, strongest a little way behind the front. */
function raiseMargins(
  grid: Grid, plates: Plate[], owner: Int16Array, at: Int32Array, contact: Int32Array,
  closing: Float32Array, pairs: Map<number, { hits: number; cause: number }>,
): void {
  const reach = 4, dist = new Int8Array(grid.count).fill(-1), source = new Int32Array(grid.count);
  let ring: number[] = [];
  contact.forEach((key, c) => { if (key > 0) { dist[c] = 0; source[c] = c; ring.push(c); } });
  for (let d = 0; d <= reach && ring.length > 0; d++) {
    const next: number[] = [];
    for (const c of ring) {
      const plate = plates[owner[c]!]!, q = at[c]!, key = contact[source[c]!]!, collision = key % 3 === 2;
      const continental = plate.thick[q]! >= CONTINENTAL_KM;
      const shape = collision ? 1 - d / (reach + 1) : Math.exp(-(((d - 1.5) / 1.1) ** 2));
      if (continental) {
        const gain = (collision ? 1.1 : 0.6) * DT * closing[source[c]!]! * shape * Math.max(0, 1 - (plate.thick[q]! - 34) / 34);
        plate.thick[q]! += gain;
        plate.recent[q]! += gain;
      } else if (!collision && d <= 3) {
        plate.volcanic[q] = Math.min(5600, plate.volcanic[q]! + 330 * DT * shape * (((q * 2654435761) >>> 0) / 2 ** 32));
      }
      const cause = pairs.get(key)!.cause;
      if (cause >= 0 && shape > 0.3) plate.cause[q] = cause;
      for (const m of neighbours(grid, c)) {
        if (dist[m]! >= 0 || (!collision && owner[m] !== owner[c])) continue;
        dist[m] = d + 1; source[m] = source[c]!; next.push(m);
      }
    }
    ring = next;
  }
}

function weather(plate: Plate): void {
  for (let q = 0; q < plate.has.length; q++) {
    if (!plate.has[q]) continue;
    if (plate.thick[q]! > 36) plate.thick[q]! -= ((plate.thick[q]! - 36) * DT) / 65;
    plate.volcanic[q]! *= Math.exp(-DT / 50);
    plate.recent[q]! *= Math.exp(-DT / RECENT_MY);
  }
}

function crustHeight(plate: Plate, q: number, now: number): number {
  const thick = plate.thick[q]!, volcanic = plate.volcanic[q]!;
  if (thick >= CONTINENTAL_KM) return (thick - 33.5) * 135 + volcanic * 0.25;
  return -2600 - 320 * Math.sqrt(Math.min(90, now - plate.born[q]!)) + volcanic;
}

function snapshot(plates: Plate[], owner: Int16Array, at: Int32Array, now: number, year: number): TectonicFrame {
  const elevation = new Int16Array(owner.length);
  for (let c = 0; c < owner.length; c++) elevation[c] = crustHeight(plates[owner[c]!]!, at[c]!, now);
  return { year, elevation, plate: Uint8Array.from(owner) };
}

/** Relative speed of two plates at a point, in radians per million years. */
const slip = (a: Plate, b: Plate, at: Vec3) =>
  Math.hypot(...cross([a.spin[0] - b.spin[0], a.spin[1] - b.spin[1], a.spin[2] - b.spin[2]], at));

const pairKey = (a: number, b: number) => (Math.min(a, b) << 8) | Math.max(a, b);

export function neighbours(grid: Grid, c: number): Int32Array {
  return grid.nbr.subarray(c * 6, c * 6 + grid.degree[c]!);
}

const position = (g: Grid, c: number): Vec3 => [g.pos[c * 3]!, g.pos[c * 3 + 1]!, g.pos[c * 3 + 2]!];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const transform = (r: number[], v: Vec3): Vec3 => [
  r[0]! * v[0] + r[1]! * v[1] + r[2]! * v[2], r[3]! * v[0] + r[4]! * v[1] + r[5]! * v[2], r[6]! * v[0] + r[7]! * v[1] + r[8]! * v[2]];

function rotation(spin: Vec3, dt: number): number[] {
  const angle = Math.hypot(...spin) * dt;
  const [x, y, z] = normalize(spin), c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}

function multiply(a: number[], b: number[]): number[] {
  return Array.from({ length: 9 }, (_, i) => {
    const r = Math.floor(i / 3) * 3, c = i % 3;
    return a[r]! * b[c]! + a[r + 1]! * b[c + 3]! + a[r + 2]! * b[c + 6]!;
  });
}
