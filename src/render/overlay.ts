import { DataTexture, FloatType, NearestFilter, RGBAFormat, UnsignedByteType } from "three";
import type { Grid } from "../core/grid";

/** Cells per row; the shader counts on it. */
const ROW = 512;
const smooth = (lo: number, hi: number, v: number) => { const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/** One colour per grid cell, laid over the land when seen from high up. */
export class Overlay {
  readonly uniforms;
  private readonly rows: number;
  private readonly colours: DataTexture;
  private opacity = 0;

  constructor(private readonly grid: Grid) {
    this.rows = Math.ceil(grid.count / ROW);
    const parts = new Float32Array(ROW * this.rows * 12).fill(-1);
    for (let c = 0; c < grid.count; c++) {
      for (let k = 0; k < 3; k++) parts[c * 12 + k] = grid.pos[c * 3 + k]!;
      for (let k = 0; k < 6; k++) parts[c * 12 + 3 + k] = grid.nbr[c * 6 + k]!;
    }
    const cells = new DataTexture(parts, ROW * 3, this.rows, RGBAFormat, FloatType);
    this.colours = new DataTexture(new Uint8Array(ROW * this.rows * 4), ROW, this.rows, RGBAFormat, UnsignedByteType);
    for (const t of [cells, this.colours]) Object.assign(t, { minFilter: NearestFilter, magFilter: NearestFilter, needsUpdate: true });
    this.uniforms = { uCells: { value: cells }, uCellColours: { value: this.colours }, uOverlay: { value: 0 }, uPixel: { value: 0.001 } };
  }

  set(colours: Uint8Array | null, opacity: number): void {
    if (colours && colours.length !== this.grid.count * 4) throw new RangeError(`An overlay needs ${this.grid.count * 4} bytes, not ${colours.length}`);
    this.opacity = colours ? opacity : 0;
    if (!colours) return;
    (this.colours.image.data as Uint8Array).set(colours);
    this.colours.needsUpdate = true;
  }

  update(altitude: number, pixelsPerRadian: number): void {
    this.uniforms.uOverlay.value = this.opacity * smooth(20_000, 45_000, altitude);
    this.uniforms.uPixel.value = 1 / pixelsPerRadian;
  }

  dispose(): void { this.uniforms.uCells.value.dispose(); this.colours.dispose(); }
}
