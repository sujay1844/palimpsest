import { crc32, deflateSync } from "node:zlib";
import type { Grid } from "../src/core/grid";

export type Rgb = readonly [number, number, number];

export function encodePng(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); out.set(body, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Equirectangular rendering of a per-cell colour, optionally lit by a height field. */
export function paintMap(grid: Grid, width: number, colour: (cell: number) => Rgb, height?: ArrayLike<number>, relief = 0.0006): Uint8Array {
  const rows = width / 2, cells = new Int32Array(width * rows), out = new Uint8Array(width * rows * 3);
  for (let y = 0, hint = 0; y < rows; y++) for (let x = 0; x < width; x++) {
    const lat = Math.PI * (0.5 - (y + 0.5) / rows), lon = 2 * Math.PI * ((x + 0.5) / width - 0.5);
    cells[y * width + x] = hint = grid.nearest(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon), hint);
  }
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!, west = cells[i % width ? i - 1 : i]!, north = cells[i >= width ? i - width : i]!;
    const slope = height ? Math.max(0, height[c]!) * 2 - Math.max(0, height[west]!) - Math.max(0, height[north]!) : 0;
    const light = Math.max(0.55, Math.min(1.4, 1 + slope * relief));
    colour(c).forEach((v, k) => { out[i * 3 + k] = Math.min(255, v * light); });
  }
  return out;
}

export function ramp(stops: readonly (readonly [number, Rgb])[]): (v: number) => Rgb {
  return (v) => {
    const i = stops.findIndex(([s]) => s > v);
    if (i === 0) return stops[0]![1];
    if (i < 0) return stops[stops.length - 1]![1];
    const [a, ca] = stops[i - 1]!, [b, cb] = stops[i]!, t = (v - a) / (b - a);
    return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
  };
}

export const hypsometric = ramp([
  [-6000, [14, 28, 66]], [-3500, [26, 56, 108]], [-800, [52, 104, 156]], [0, [118, 172, 196]], [1, [98, 140, 86]],
  [500, [158, 172, 104]], [1400, [186, 158, 104]], [2600, [142, 108, 84]], [4200, [232, 230, 228]]]);
