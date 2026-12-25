import { expect, test } from "bun:test";
import { BIOMES } from "../src/sim/climate";
import { growPlanet } from "../src/sim/planet";

const w = growPlanet("a", undefined, 6, 5), { grid, climate, water, terrain: { elevation } } = w;
const cells = [...grid.degree.keys()], mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

test("climate fields are finite and physically ordered", () => {
  for (const f of [climate.rain, climate.temperature, climate.seasonality, climate.fertility, water.discharge]) expect(f.every(Number.isFinite)).toBe(true);
  expect(climate.rain.every((r) => r >= 0)).toBe(true);
  const at = (lo: number, hi: number, f: Float32Array) => mean(cells.filter((c) => { const l = Math.abs(grid.latitude(c)); return l >= lo && l < hi; }).map((c) => f[c]!));
  expect(at(0, 0.2, climate.temperature)).toBeGreaterThan(at(0.9, 1.2, climate.temperature) + 15);
  expect(at(0, 0.15, climate.rain)).toBeGreaterThan(at(0.4, 0.6, climate.rain));
});

test("ocean biomes sit exactly on the sea", () => {
  for (const c of cells) {
    const b = BIOMES[climate.biome[c]!]!;
    if (b === "ocean") expect(elevation[c]!).toBeLessThanOrEqual(0);
    if (elevation[c]! > 0) expect(b).not.toBe("ocean");
  }
});

test("rivers run downhill, grow downstream and join what they claim to join", () => {
  expect(water.rivers.length).toBeGreaterThan(5);
  for (const r of water.rivers) {
    for (let i = 1; i < r.cells.length; i++) {
      expect(water.flowTo[r.cells[i]!]).toBe(r.cells[i - 1]!);
      expect(water.discharge[r.cells[i]!]!).toBeLessThanOrEqual(water.discharge[r.cells[i - 1]!]!);
    }
    const end = water.flowTo[r.cells[0]!]!;
    if (r.parent < 0) expect(elevation[end]!).toBeLessThanOrEqual(0);
    else expect(water.riverAt[end]).toBe(r.parent);
    expect(w.chronicle.why(r.cause).at(-1)!.kind).toBe("origin");
  }
});
