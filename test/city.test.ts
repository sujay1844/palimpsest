import { expect, test } from "bun:test";
import { radiusFor } from "../src/city/footprint";
import { planTown, type Road, type Site } from "../src/city/plan";
import { turnOf } from "../src/sim/people";
import { sampleTown } from "./sample-town";

const river: Site = { wet: (x, y) => Math.abs(y - 140 - 30 * Math.sin(x / 200)) < 22, slope: () => 0.05 };
const straight = (a: number): Road => Array.from({ length: 80 }, (_, i) => [Math.cos(a) * (i + 1) * 70, Math.sin(a) * (i + 1) * 70]);
const roads = [0.3, 2.2, 4.1].map(straight), town = sampleTown(40_000), plan = planTown(town, roads, river, "s");

test("the same town is always laid out the same way", () => {
  expect(planTown(town, roads, river, "s")).toEqual(plan);
  expect(planTown(town, roads, river, "other").buildings[50]).not.toEqual(plan.buildings[50]);
});

test("nothing is built in the river, on a street, or before the town was founded", () => {
  expect(plan.buildings.length).toBeGreaterThan(800);
  for (const b of plan.buildings) {
    expect(river.wet(b.x, b.y)).toBe(false);
    expect(b.year).toBeGreaterThanOrEqual(town.founded);
  }
  const centres = plan.streets.flatMap((s) => s.points.map(([x, y]) => [x, y, s.width / 2] as const));
  for (const b of plan.buildings.slice(0, 400)) for (const [x, y, half] of centres) expect(Math.hypot(b.x - x, b.y - y)).toBeGreaterThan(half);
});

test("bridges start and end on dry land and cross water", () => {
  expect(plan.bridges.length).toBeGreaterThan(0);
  for (const { from, to } of plan.bridges) {
    expect(river.wet(...from) || river.wet(...to)).toBe(false);
    expect(river.wet((from[0] + to[0]) / 2, (from[1] + to[1]) / 2)).toBe(true);
  }
});

test("buildings near the centre are older, and the town fits its population", () => {
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length, r = plan.radius;
  const at = (lo: number, hi: number) => mean(plan.buildings.filter((b) => { const d = Math.hypot(b.x, b.y); return d >= lo * r && d < hi * r; }).map((b) => b.year));
  expect(at(0, 0.35)).toBeLessThan(at(0.7, 1));
  expect(radiusFor(town.population[turnOf(0)]!)).toBeCloseTo(r, 3);
});

test("walls get wider with time and have gates", () => {
  expect(plan.walls.length).toBeGreaterThan(1);
  plan.walls.forEach((w, i) => {
    expect(w.gates.length).toBeGreaterThan(0);
    if (i > 0) expect(Math.hypot(...w.points[0]!)).toBeGreaterThan(Math.hypot(...plan.walls[i - 1]!.points[0]!));
  });
});

test("main streets run along the roads that lead into town", () => {
  const winding: Road = Array.from({ length: 60 }, (_, i) => [(i + 1) * 60, 90 * Math.sin((i + 1) / 6)]), dry: Site = { wet: () => false, slope: () => 0 };
  const [main] = planTown(town, [winding], dry, "s").streets.filter((s) => s.width === 9 && s.points[1]![0] > 0);
  for (const [x, y] of main!.points.slice(8, -2)) expect(Math.abs(y - 90 * Math.sin(x / 360))).toBeLessThan(18);
});

test("a burned town stood before its fire, and nothing rises in a dead one", () => {
  const burned = { ...town, burned: [-900] }, standing = (year: number) => planTown(burned, roads, river, "s").buildings.filter((b) => b.year <= year && (b.cleared ?? Infinity) > year).length;
  expect(standing(-901)).toBeGreaterThan(standing(-900));
  expect(standing(-870)).toBeGreaterThan(standing(-901) * 0.95);
  const lost = { ...burned, ended: -890 };
  for (const b of planTown(lost, roads, river, "s").buildings) expect(b.year).toBeLessThan(-890);
});
