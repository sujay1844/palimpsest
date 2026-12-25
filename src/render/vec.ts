/** Double-precision vectors: at planet scale three's 32-bit uniforms are too coarse to stand on. */
export type Vec = [number, number, number];

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
export const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Vec =>
  [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
/** a + b * k */
export const along = (a: ArrayLike<number>, b: ArrayLike<number>, k: number): Vec => [a[0]! + b[0]! * k, a[1]! + b[1]! * k, a[2]! + b[2]! * k];
export const times = (a: ArrayLike<number>, k: number): Vec => [a[0]! * k, a[1]! * k, a[2]! * k];
export const length = (a: ArrayLike<number>) => Math.sqrt(dot(a, a));
export const unit = (a: ArrayLike<number>): Vec => times(a, 1 / (length(a) || 1));
export const angle = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.atan2(length(cross(a, b)), dot(a, b));

/** Turns `v` about a unit axis. */
export function turn(v: ArrayLike<number>, axis: ArrayLike<number>, by: number): Vec {
  const c = Math.cos(by), s = Math.sin(by), side = cross(axis, v), k = dot(axis, v) * (1 - c);
  return [v[0]! * c + side[0] * s + axis[0]! * k, v[1]! * c + side[1] * s + axis[1]! * k, v[2]! * c + side[2] * s + axis[2]! * k];
}

/** East and north at a place on the sphere. */
export function compass(up: ArrayLike<number>): { east: Vec; north: Vec } {
  const flat = Math.hypot(up[0]!, up[2]!), east: Vec = flat > 1e-9 ? [up[2]! / flat, 0, -up[0]! / flat] : [1, 0, 0];
  return { east, north: cross(up, east) };
}

/** Unit vector for a latitude and longitude in degrees; +Y is north and longitude 0 faces +Z. */
export const place = (lat: number, lon: number): Vec => {
  const a = (lat * Math.PI) / 180, o = (lon * Math.PI) / 180;
  return [Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o)];
};
