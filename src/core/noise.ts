import type { Rng } from "./rng";

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Gradient noise in 3D, sampled directly on the sphere so there are no seams or poles. */
export class Noise {
  private readonly perm = new Uint8Array(512);

  constructor(rng: Rng) {
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = rng.int(i + 1);
      [p[i], p[j]] = [p[j]!, p[i]!];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]!;
  }

  /** Roughly in [-1, 1]. */
  at(x: number, y: number, z: number): number {
    const P = this.perm;
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = P[X]! + Y, B = P[X + 1]! + Y;
    const AA = P[A]! + Z, AB = P[A + 1]! + Z, BA = P[B]! + Z, BB = P[B + 1]! + Z;
    const x00 = grad(P[AA]!, x, y, z), x10 = grad(P[BA]!, x - 1, y, z);
    const x01 = grad(P[AB]!, x, y - 1, z), x11 = grad(P[BB]!, x - 1, y - 1, z);
    const y00 = grad(P[AA + 1]!, x, y, z - 1), y10 = grad(P[BA + 1]!, x - 1, y, z - 1);
    const y01 = grad(P[AB + 1]!, x, y - 1, z - 1), y11 = grad(P[BB + 1]!, x - 1, y - 1, z - 1);
    const a = x00 + u * (x10 - x00), b = x01 + u * (x11 - x01);
    const c = y00 + u * (y10 - y00), d = y01 + u * (y11 - y01);
    const e = a + v * (b - a), f = c + v * (d - c);
    return e + w * (f - e);
  }

  fbm(x: number, y: number, z: number, octaves: number, gain = 0.5): number {
    let sum = 0, amp = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.at(x, y, z);
      norm += amp;
      amp *= gain; x = x * 2 + 17.3; y = y * 2 + 5.1; z = z * 2 + 31.7;
    }
    return sum / norm;
  }

  /** Sharp-crested noise in [0, 1], for mountains. */
  ridged(x: number, y: number, z: number, octaves: number, gain = 0.5): number {
    let sum = 0, amp = 1, norm = 0, prev = 1;
    for (let i = 0; i < octaves; i++) {
      const r = (1 - Math.min(1, Math.abs(this.at(x, y, z)))) ** 2;
      sum += amp * r * prev;
      norm += amp;
      prev = r; amp *= gain; x = x * 2 + 11.9; y = y * 2 + 43.7; z = z * 2 + 7.3;
    }
    return sum / norm;
  }
}

function grad(hash: number, x: number, y: number, z: number): number {
  const h = hash & 15, u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
}
