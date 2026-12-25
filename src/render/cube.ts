import { RADIUS } from "./relief";

type Axis = readonly [number, number, number];
/** Outward normal, then the u and v axes, with u x v = normal. */
const FACES: readonly (readonly [Axis, Axis, Axis])[] = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

/** Arc length of a cube face through its middle, in metres. */
export const FACE = (RADIUS * Math.PI) / 2;
export const patchSize = (level: number) => FACE / 2 ** level;

/** Unit vector for a point on a cube face, with u and v in [-1, 1]. Equal steps in u cover nearly equal angles. */
export function onFace(face: number, u: number, v: number, out: Float64Array | number[] = [0, 0, 0], at = 0): Float64Array | number[] {
  const [n, a, b] = FACES[face]!, s = Math.tan((u * Math.PI) / 4), t = Math.tan((v * Math.PI) / 4), l = Math.sqrt(1 + s * s + t * t);
  for (let k = 0; k < 3; k++) out[at + k] = (n[k]! + a[k]! * s + b[k]! * t) / l;
  return out;
}

/** Inverse of `onFace` for a chosen face; meaningless for directions behind it. */
export function toFace(face: number, x: number, y: number, z: number): [number, number] {
  const [n, a, b] = FACES[face]!, w = n[0] * x + n[1] * y + n[2] * z;
  const angle = (axis: Axis) => (Math.atan((axis[0] * x + axis[1] * y + axis[2] * z) / w) * 4) / Math.PI;
  return w > 0 ? [angle(a), angle(b)] : [Infinity, Infinity];
}

export function faceOf(x: number, y: number, z: number): number {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (ax >= ay && ax >= az) return x > 0 ? 0 : 1;
  if (ay >= az) return y > 0 ? 2 : 3;
  return z > 0 ? 4 : 5;
}
