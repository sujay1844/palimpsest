import { expect, test } from "bun:test";
import { Chronicle } from "../src/core/causes";
import { Grid } from "../src/core/grid";
import { Rng } from "../src/core/rng";
import { simulateTectonics } from "../src/sim/tectonics";
import { carveTerrain, drain } from "../src/sim/terrain";

function build(seed: string) {
  const rng = new Rng(seed), chronicle = new Chronicle(), coarse = new Grid(5), fine = new Grid(6);
  const origin = chronicle.record({ kind: "origin", year: -4.5e9, title: "Origin", text: "", cell: -1, because: [] });
  const tectonics = simulateTectonics(coarse, rng.fork("t"), chronicle, origin);
  return { chronicle, fine, tectonics, terrain: carveTerrain(fine, tectonics, rng.fork("e")) };
}
const w = build("a");

test("the same seed grows the same planet, another seed does not", () => {
  expect(Bun.hash(build("a").terrain.elevation.buffer)).toBe(Bun.hash(w.terrain.elevation.buffer));
  expect(Bun.hash(build("b").terrain.elevation.buffer)).not.toBe(Bun.hash(w.terrain.elevation.buffer));
});

test("terrain is finite, with sensible land and relief", () => {
  const e = w.terrain.elevation, land = e.filter((h) => h > 0).length / e.length;
  expect(e.every(Number.isFinite)).toBe(true);
  expect(land).toBeGreaterThan(0.22); expect(land).toBeLessThan(0.42);
  const heights = e.filter((h) => h > 0).sort(), median = heights[heights.length >> 1]!;
  expect(median).toBeGreaterThan(150); expect(median).toBeLessThan(1100);
  expect(Math.max(...e)).toBeGreaterThan(1800); expect(Math.max(...e)).toBeLessThan(10_000);
});

test("every land cell drains to the sea without ever flowing uphill", () => {
  const { flowTo, filled, order } = drain(w.fine, w.terrain.elevation), rank = new Int32Array(w.fine.count).fill(-1);
  order.forEach((c, i) => { rank[c] = i; });
  expect(order.length).toBe(w.terrain.elevation.filter((h) => h > 0).length);
  for (const c of order) {
    expect(filled[flowTo[c]!]!).toBeLessThan(filled[c]!);
    expect(rank[flowTo[c]!]!).toBeLessThan(rank[c]!);
  }
});

test("every cell's terrain is explained by a chain that reaches the origin", () => {
  for (const id of new Set(w.terrain.cause)) expect(w.chronicle.why(id).at(-1)!.kind).toBe("origin");
});
