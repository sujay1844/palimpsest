import type { Rng } from "../core/rng";

const GX = [1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0, 1, 0, -1, 0];
const GY = [1, 1, -1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1];
const GZ = [0, 0, 0, 0, 1, 1, -1, -1, 1, 1, -1, -1, 0, 1, 0, -1];

/** Gradient noise that also yields its exact slope, which erosion-like detail needs. Results land in `v`, `dx`, `dy`, `dz`. */
export class SlopeNoise {
  v = 0; dx = 0; dy = 0; dz = 0;
  private readonly perm = new Uint8Array(1024);
  private readonly jitter = new Float64Array(768);

  constructor(rng: Rng) {
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = rng.int(i + 1);
      [p[i], p[j]] = [p[j]!, p[i]!];
    }
    for (let i = 0; i < 1024; i++) this.perm[i] = p[i & 255]!;
    for (let i = 0; i < 768; i++) this.jitter[i] = rng.range(0.25, 0.75);
  }

  at(x: number, y: number, z: number): number {
    const P = this.perm, fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10);
    const du = 30 * x * x * (x - 1) * (x - 1), dv = 30 * y * y * (y - 1) * (y - 1), dw = 30 * z * z * (z - 1) * (z - 1);
    const A = P[X]! + Y, B = P[X + 1]! + Y, AA = P[A]! + Z, AB = P[A + 1]! + Z, BA = P[B]! + Z, BB = P[B + 1]! + Z;
    const a = P[AA]! & 15, b = P[BA]! & 15, c = P[AB]! & 15, d = P[BB]! & 15;
    const e = P[AA + 1]! & 15, f = P[BA + 1]! & 15, g = P[AB + 1]! & 15, h = P[BB + 1]! & 15;
    const ax = GX[a]!, ay = GY[a]!, az = GZ[a]!, bx = GX[b]!, by = GY[b]!, bz = GZ[b]!;
    const cx = GX[c]!, cy = GY[c]!, cz = GZ[c]!, ex = GX[d]!, ey = GY[d]!, ez = GZ[d]!;
    const ix = GX[e]!, iy = GY[e]!, iz = GZ[e]!, jx = GX[f]!, jy = GY[f]!, jz = GZ[f]!;
    const kx = GX[g]!, ky = GY[g]!, kz = GZ[g]!, lx = GX[h]!, ly = GY[h]!, lz = GZ[h]!;
    const va = ax * x + ay * y + az * z, vb = bx * (x - 1) + by * y + bz * z;
    const vc = cx * x + cy * (y - 1) + cz * z, vd = ex * (x - 1) + ey * (y - 1) + ez * z;
    const ve = ix * x + iy * y + iz * (z - 1), vf = jx * (x - 1) + jy * y + jz * (z - 1);
    const vg = kx * x + ky * (y - 1) + kz * (z - 1), vh = lx * (x - 1) + ly * (y - 1) + lz * (z - 1);
    const k1 = vb - va, k2 = vc - va, k3 = ve - va, k4 = va - vb - vc + vd, k5 = va - vc - ve + vg, k6 = va - vb - ve + vf;
    const k7 = vb - va + vc - vd + ve - vf - vg + vh, uv = u * v, vw = v * w, uw = u * w, uvw = uv * w;
    const mix = (p0: number, p1: number, p2: number, p3: number, p4: number, p5: number, p6: number, p7: number) =>
      p0 + u * (p1 - p0) + v * (p2 - p0) + w * (p4 - p0) + uv * (p0 - p1 - p2 + p3) + vw * (p0 - p2 - p4 + p6) + uw * (p0 - p1 - p4 + p5)
      + uvw * (p1 - p0 + p2 - p3 + p4 - p5 - p6 + p7);
    this.dx = mix(ax, bx, cx, ex, ix, jx, kx, lx) + du * (k1 + v * k4 + w * k6 + vw * k7);
    this.dy = mix(ay, by, cy, ey, iy, jy, ky, ly) + dv * (k2 + w * k5 + u * k4 + uw * k7);
    this.dz = mix(az, bz, cz, ez, iz, jz, kz, lz) + dw * (k3 + u * k6 + v * k5 + uv * k7);
    return this.v = va + u * k1 + v * k2 + w * k3 + uv * k4 + vw * k5 + uw * k6 + uvw * k7;
  }

  /** Rills running down a slope: waves whose crests lie across `(tx, ty, tz)`, the direction level with the hillside. */
  rills(x: number, y: number, z: number, tx: number, ty: number, tz: number): number {
    const P = this.perm, J = this.jitter, fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    let sum = 0, slope = 0, all = 0;
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) {
      const row = P[P[(fx + i) & 255]! + ((fy + j) & 255)]!;
      for (let k = -1; k < 2; k++) {
        const h = P[row + ((fz + k) & 255)]! * 3, dx = x - fx - i - J[h]!, dy = y - fy - j - J[h + 1]!, dz = z - fz - k - J[h + 2]!, q = 1 - (dx * dx + dy * dy + dz * dz) / 1.5;
        if (q <= 0) continue;
        const w = q * q * q, a = 7.2 * (dx * tx + dy * ty + dz * tz);
        sum += w * Math.cos(a); slope -= w * Math.sin(a); all += w;
      }
    }
    this.dx = (slope / all) * tx; this.dy = (slope / all) * ty; this.dz = (slope / all) * tz;
    return this.v = sum / all;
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
}
