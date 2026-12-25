export interface TriSample { cells: [number, number, number]; weights: [number, number, number] }

/** Geodesic grid: every cell is an icosphere vertex with 6 neighbours (12 cells have 5), in counter-clockwise order. */
export class Grid {
  readonly count: number;
  /** Unit positions, xyz interleaved. +Y is north. */
  readonly pos: Float64Array;
  /** Six slots per cell, -1 padded. */
  readonly nbr: Int32Array;
  readonly degree: Uint8Array;
  readonly tris: Uint32Array;

  constructor(readonly level: number) {
    const { verts, tris } = icosphere(level);
    this.count = verts.length / 3;
    this.pos = Float64Array.from(verts);
    this.tris = tris;
    this.nbr = new Int32Array(this.count * 6).fill(-1);
    this.degree = new Uint8Array(this.count);
    this.linkNeighbours();
  }

  private linkNeighbours(): void {
    const { count, tris, nbr, degree } = this;
    const from = new Int32Array(count * 6), to = new Int32Array(count * 6);
    for (let t = 0; t < tris.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const v = tris[t + k]!, slot = v * 6 + degree[v]!++;
        from[slot] = tris[t + ((k + 1) % 3)]!;
        to[slot] = tris[t + ((k + 2) % 3)]!;
      }
    }
    for (let v = 0; v < count; v++) {
      const base = v * 6, deg = degree[v]!;
      let cur = from[base]!;
      for (let k = 0; k < deg; k++) {
        nbr[base + k] = cur;
        for (let j = 0; j < deg; j++) if (from[base + j] === cur) { cur = to[base + j]!; break; }
      }
    }
  }

  dot(cell: number, x: number, y: number, z: number): number {
    const i = cell * 3;
    return this.pos[i]! * x + this.pos[i + 1]! * y + this.pos[i + 2]! * z;
  }

  latitude(cell: number): number { return Math.asin(Math.max(-1, Math.min(1, this.pos[cell * 3 + 1]!))); }

  /** Great-circle angle between two cells, in radians. */
  angle(a: number, b: number): number {
    const i = b * 3;
    return Math.acos(Math.max(-1, Math.min(1, this.dot(a, this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!))));
  }

  /** Cell nearest to a unit vector. Passing a nearby `hint` makes coherent lookups almost free. */
  nearest(x: number, y: number, z: number, hint = -1): number {
    let best = hint;
    if (best < 0) {
      best = 0;
      const coarse = Math.min(162, this.count);
      for (let c = 1; c < coarse; c++) if (this.dot(c, x, y, z) > this.dot(best, x, y, z)) best = c;
    }
    let bestDot = this.dot(best, x, y, z);
    for (;;) {
      const at = best;
      for (let k = at * 6, end = k + this.degree[at]!; k < end; k++) {
        const n = this.nbr[k]!, d = this.dot(n, x, y, z);
        if (d > bestDot) { bestDot = d; best = n; }
      }
      if (best === at) return best;
    }
  }

  /** Triangle around a unit vector, with barycentric weights that sum to 1. */
  locate(x: number, y: number, z: number, hint = -1): TriSample {
    const p = this.pos, a = this.nearest(x, y, z, hint), deg = this.degree[a]!;
    let result: TriSample | undefined, bestMin = -Infinity;
    for (let k = 0; k < deg; k++) {
      const b = this.nbr[a * 6 + k]!, c = this.nbr[a * 6 + ((k + 1) % deg)]!;
      const wa = triple(p, b, c, x, y, z), wb = triple(p, c, a, x, y, z), wc = triple(p, a, b, x, y, z);
      const min = Math.min(wa, wb, wc);
      if (min <= bestMin) continue;
      bestMin = min;
      const ca = Math.max(0, wa), cb = Math.max(0, wb), cc = Math.max(0, wc), s = ca + cb + cc;
      result = { cells: [a, b, c], weights: [ca / s, cb / s, cc / s] };
      if (min >= 0) break;
    }
    return result!;
  }

  sample(field: ArrayLike<number>, x: number, y: number, z: number, hint = -1): number {
    const { cells, weights } = this.locate(x, y, z, hint);
    return field[cells[0]]! * weights[0] + field[cells[1]]! * weights[1] + field[cells[2]]! * weights[2];
  }
}

/** (b x c) . p */
function triple(p: Float64Array, b: number, c: number, x: number, y: number, z: number): number {
  const bx = p[b * 3]!, by = p[b * 3 + 1]!, bz = p[b * 3 + 2]!;
  const cx = p[c * 3]!, cy = p[c * 3 + 1]!, cz = p[c * 3 + 2]!;
  return (by * cz - bz * cy) * x + (bz * cx - bx * cz) * y + (bx * cy - by * cx) * z;
}

function icosphere(level: number): { verts: number[]; tris: Uint32Array } {
  const t = (1 + Math.sqrt(5)) / 2, verts: number[] = [];
  const add = (x: number, y: number, z: number): number => {
    const l = Math.hypot(x, y, z);
    return verts.push(x / l, y / l, z / l) / 3 - 1;
  };
  for (const [x, y, z] of [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ] as const) add(x, y, z);
  let tris = Uint32Array.from([
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ]);
  for (let l = 0; l < level; l++) {
    const mids = new Map<number, number>(), next = new Uint32Array(tris.length * 4);
    const mid = (a: number, b: number): number => {
      const key = Math.min(a, b) * 0x4000000 + Math.max(a, b), hit = mids.get(key);
      if (hit !== undefined) return hit;
      const m = add(verts[a * 3]! + verts[b * 3]!, verts[a * 3 + 1]! + verts[b * 3 + 1]!, verts[a * 3 + 2]! + verts[b * 3 + 2]!);
      mids.set(key, m);
      return m;
    };
    for (let i = 0, o = 0; i < tris.length; i += 3, o += 12) {
      const a = tris[i]!, b = tris[i + 1]!, c = tris[i + 2]!;
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      next.set([a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca], o);
    }
    tris = next;
  }
  return { verts, tris };
}
