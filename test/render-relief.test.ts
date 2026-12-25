import { expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { onFace, patchSize, toFace } from "../src/render/cube";
import { buildPatch, QUADS, TEXELS_PER_VERTEX, VERTS, type PatchData, type PatchKey } from "../src/render/patch";
import { buildRelief, createHeightAt, RADIUS, Relief } from "../src/render/relief";
import { NO_WORKS } from "../src/render/works";
import { reviveGrid } from "../src/worker/transfer";
import { growPlanet } from "../src/sim/planet";

const planet = growPlanet("palimpsest"), data = buildRelief(planet), { grid } = planet, relief = new Relief(grid, data);
const cell = (c: number) => [grid.pos[c * 3]!, grid.pos[c * 3 + 1]!, grid.pos[c * 3 + 2]!] as const;
const spots = (() => { const rng = new Rng("spots"); return Array.from({ length: 4000 }, () => rng.unitVector()); })();

/** Absolute position of a patch's vertex, as drawn before any melting. */
function vertex({ centre, vertices }: PatchData, row: number, col: number, melted = false): number[] {
  const floats = new Float32Array(vertices.buffer), o = (row * VERTS * TEXELS_PER_VERTEX + col) * 4;
  return centre.map((c, a) => c + floats[o + a]! + (melted ? floats[o + VERTS * 4 + a]! : 0));
}
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, k) => v - b[k]!));

test("height is the same on every call, in any order, and in a worker's copy of the planet", () => {
  const page = createHeightAt(planet), copy = structuredClone({ grid, data }), worker = new Relief(reviveGrid(copy.grid), copy.data), first = spots.map(page);
  expect([...spots].reverse().map(page).reverse()).toEqual(first);
  expect(spots.map((p) => worker.heightAt(...p))).toEqual(first);
  expect(first.every(Number.isFinite)).toBe(true);
});

test("detail never turns land into sea or sea into land at a cell's centre", () => {
  const flipped = Array.from({ length: grid.count }, (_, c) => c).filter((c) => (relief.heightAt(...cell(c)) > 0) !== (planet.terrain.elevation[c]! > 0));
  expect(flipped).toEqual([]);
});

test("height has no jumps", () => {
  const worst = spots.map(([x, y, z]) => {
    const h = relief.heightAt(x, y, z), e = 0.5 / RADIUS, l = Math.hypot(x + e, y, z - e);
    return Math.abs(relief.heightAt((x + e) / l, y / l, (z - e) / l) - h);
  }).reduce((a, b) => Math.max(a, b));
  expect(worst).toBeLessThan(4);
});

test("points on a cube face map back to where they came from", () => {
  for (let face = 0; face < 6; face++) for (const [u, v] of [[0.3, -0.8], [-1, 1], [0, 0]] as const) {
    const [x, y, z] = onFace(face, u, v) as [number, number, number], back = toFace(face, x, y, z);
    expect(back[0]).toBeCloseTo(u, 9);
    expect(back[1]).toBeCloseTo(v, 9);
  }
});

test("patches either side of a cube edge meet exactly", () => {
  const level = 5, n = 2 ** level, rim: { point: number[]; face: number }[] = [];
  for (let face = 0; face < 6; face++) for (const [i, j, along] of [[0, 9, "col0"], [n - 1, 9, "col1"], [9, 0, "row0"], [9, n - 1, "row1"], [0, n - 10, "col0"], [n - 1, n - 10, "col1"], [n - 10, 0, "row0"], [n - 10, n - 1, "row1"]] as const) {
    const patch = buildPatch(relief, NO_WORKS(grid), { face, level, i, j });
    for (let k = 0; k <= QUADS; k++) rim.push({ face, point: along === "col0" ? vertex(patch, k, 0) : along === "col1" ? vertex(patch, k, QUADS) : along === "row0" ? vertex(patch, 0, k) : vertex(patch, QUADS, k) });
  }
  for (const { point, face } of rim) {
    const nearest = Math.min(...rim.filter((o) => o.face !== face).map((o) => apart(o.point, point)));
    expect(nearest).toBeLessThan(0.1);
  }
});

test("a patch fully melted lies on its parent, and the finest mesh stands on heightAt", () => {
  const [u, v] = toFace(4, 0.2, 0.3, 0.9), at = (level: number, face: number, a: number, b: number): PatchKey => ({ face, level, i: Math.floor(((a + 1) / 2) * 2 ** level), j: Math.floor(((b + 1) / 2) * 2 ** level) });
  for (const level of [4, 8, 12]) {
    const child = at(level, 4, u, v), parent = { ...child, level: level - 1, i: child.i >> 1, j: child.j >> 1 }, small = buildPatch(relief, NO_WORKS(grid), child), large = buildPatch(relief, NO_WORKS(grid), parent);
    for (let r = 0; r <= QUADS; r += 2) for (let c = 0; c <= QUADS; c += 2) {
      const over = vertex(large, r / 2 + (child.j & 1) * (QUADS / 2), c / 2 + (child.i & 1) * (QUADS / 2));
      expect(apart(vertex(small, r, c, true), over)).toBeLessThan(Math.max(0.05, patchSize(level) * 1e-6));
    }
  }
  const key = at(15, 4, u, v), fine = buildPatch(relief, NO_WORKS(grid), key), span = 2 / 2 ** 15;
  for (let r = 0; r <= QUADS; r += 7) for (let c = 0; c <= QUADS; c += 7) {
    const p = onFace(4, -1 + (key.i + c / QUADS) * span, -1 + (key.j + r / QUADS) * span) as [number, number, number];
    expect(Math.abs(Math.hypot(...vertex(fine, r, c)) - RADIUS - relief.surfaceAt(...p))).toBeLessThan(0.35);
  }
});
