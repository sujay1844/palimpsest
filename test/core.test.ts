import { describe, expect, test } from "bun:test";
import { Chronicle } from "../src/core/causes";
import { Grid } from "../src/core/grid";
import { Noise } from "../src/core/noise";
import { Rng } from "../src/core/rng";

describe("rng", () => {
  test("same seed repeats, forks are independent of draw order", () => {
    const a = new Rng("x"), b = new Rng("x");
    expect(Array.from({ length: 50 }, () => a.next())).toEqual(Array.from({ length: 50 }, () => b.next()));
    expect(a.fork("k").next()).toBe(new Rng("x").fork("k").next());
    expect(new Rng("x").next()).not.toBe(new Rng("y").next());
  });
  test("is uniform", () => {
    const r = new Rng("u"), bins = new Array(10).fill(0);
    for (let i = 0; i < 100_000; i++) bins[r.int(10)]++;
    for (const b of bins) expect(Math.abs(b - 10_000)).toBeLessThan(500);
  });
});

describe("grid", () => {
  const g = new Grid(5), r = new Rng("grid");
  test("has geodesic topology with symmetric, ordered neighbours", () => {
    expect(g.count).toBe(10 * 4 ** 5 + 2);
    expect(g.degree.filter((d) => d === 5).length).toBe(12);
    for (let c = 0; c < g.count; c++) {
      const ns = [...g.nbr.subarray(c * 6, c * 6 + g.degree[c]!)];
      expect(new Set(ns).size).toBe(g.degree[c]!);
      ns.forEach((n, k) => {
        expect(g.nbr.subarray(n * 6, n * 6 + 6).includes(c)).toBe(true);
        expect(g.nbr.subarray(n * 6, n * 6 + 6).includes(ns[(k + 1) % ns.length]!)).toBe(true);
      });
    }
  });
  test("nearest matches brute force, with and without a bad hint", () => {
    for (let i = 0; i < 300; i++) {
      const [x, y, z] = r.unitVector();
      let best = 0;
      for (let c = 1; c < g.count; c++) if (g.dot(c, x, y, z) > g.dot(best, x, y, z)) best = c;
      expect(g.nearest(x, y, z)).toBe(best);
      expect(g.nearest(x, y, z, r.int(g.count))).toBe(best);
    }
  });
  test("interpolation reproduces a smooth field", () => {
    const xs = Float64Array.from({ length: g.count }, (_, c) => g.pos[c * 3]!);
    for (let i = 0; i < 2000; i++) {
      const [x, y, z] = r.unitVector();
      expect(Math.abs(g.sample(xs, x, y, z) - x)).toBeLessThan(2e-3);
    }
  });
});

test("noise is bounded, varied and deterministic", () => {
  const n = new Noise(new Rng("n")), m = new Noise(new Rng("n")), r = new Rng("p");
  let lo = 1, hi = -1;
  for (let i = 0; i < 50_000; i++) {
    const p = [r.range(-50, 50), r.range(-50, 50), r.range(-50, 50)] as const, v = n.at(...p);
    expect(v).toBe(m.at(...p));
    lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  expect(lo).toBeGreaterThan(-1.1); expect(hi).toBeLessThan(1.1);
  expect(hi - lo).toBeGreaterThan(1.2);
});

test("every why-chain ends at the origin, and nothing cites the future", () => {
  const c = new Chronicle(), base = { text: "", cell: -1 };
  const o = c.record({ ...base, kind: "origin", year: -4e9, title: "Origin", because: [] });
  const m = c.record({ ...base, kind: "range", year: -1e8, title: "Range", because: [o] });
  const t = c.record({ ...base, kind: "settlement", year: -900, title: "Town", because: [m, o] });
  expect(c.why(t).map((x) => x.id)).toEqual([t, m, o]);
  expect(() => c.record({ ...base, kind: "war", year: -2e8, title: "Early", because: [m] })).toThrow();
  expect(() => c.record({ ...base, kind: "war", year: 0, title: "Uncaused", because: [] })).toThrow();
});
