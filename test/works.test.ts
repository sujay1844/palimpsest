import { expect, test } from "bun:test";
import { siteTowns } from "../src/city/siting";
import { surveyTown } from "../src/city/survey";
import { buildPatch } from "../src/render/patch";
import { faceOf, toFace } from "../src/render/cube";
import { buildRelief, Relief } from "../src/render/relief";
import { layWorks, metresApart } from "../src/render/works";
import { growWorld } from "../src/sim/world";

const world = growWorld("palimpsest"), { grid } = world, relief = new Relief(grid, buildRelief(world));
const settlements = siteTowns(world.history.settlements, relief), history = { ...world.history, settlements }, works = layWorks(world.seed, grid, history);
const peak = (s: (typeof settlements)[number]) => Math.max(...s.population), biggest = [...settlements].sort((a, b) => peak(b) - peak(a));

test("nearly every town stands on dry ground, and river towns stand by their river", () => {
  const wet = settlements.filter((s) => relief.isWater(...s.site));
  expect(wet.length).toBeLessThan(settlements.length * 0.002);
  const byRiver = settlements.filter((s) => s.river >= 0), close = byRiver.filter((s) => { relief.isWater(...s.site); return relief.bank < 400; });
  expect(close.length).toBeGreaterThan(byRiver.length * 0.9);
});

test("each road leads from one of its towns to the other without a break", () => {
  const { roads: { point, run } } = works, routes = history.routes.filter((r) => r.kind === "road").sort((a, b) => a.opened - b.opened), at = (i: number) => point.subarray(i * 3, i * 3 + 3);
  expect(run[run.length - 1]).toBe(routes.length - 1);
  for (let i = 0, start = 0; i < run.length; i++) {
    if (run[i] === run[i + 1]) { expect(metresApart(at(i), at(i + 1))).toBeLessThan(2500); continue; }
    const { a, b } = routes[run[i]!]!;
    expect(metresApart(at(start), settlements[b]!.site)).toBeLessThan(5);
    expect(metresApart(at(i), settlements[a]!.site)).toBeLessThan(5);
    start = i + 1;
  }
});

test("the ground beneath a town knows its number, and roads carry their dates", () => {
  const town = biggest[0]!, face = faceOf(...town.site), [u, v] = toFace(face, ...town.site), n = 2 ** 9, spot = (w: number) => Math.floor(((w + 1) / 2) * n);
  const { mask, plots } = buildPatch(relief, works, { face, level: 9, i: spot(u), j: spot(v) }), inside = (w: number) => Math.floor((((w + 1) / 2) * n - spot(w)) * 64);
  const k = (inside(v) * 64 + inside(u)) * 2;
  expect(plots![k]! + plots![k + 1]! * 256 - 1).toBe(town.id);
  for (let t = 0; t < mask!.length; t += 4) if (mask![t + 1]! > 0) expect(mask![t + 2]).toBeGreaterThan(0);
});

test("the greatest towns can be surveyed quickly, on finite ground", () => {
  for (const town of biggest.slice(0, 3)) {
    const start = performance.now(), { lots } = surveyTown(town, relief, works, "temperate");
    expect(lots.reduce((s, l) => s + l.count, 0)).toBeGreaterThan(3000);
    for (const l of lots) expect(l.each.aPlace!.array.every(Number.isFinite)).toBe(true);
    expect(performance.now() - start).toBeLessThan(6000);
  }
});

test("great cities can be lost, and their ruins say why", () => {
  const lost = settlements.filter((s) => s.ended !== null && peak(s) > 3000);
  expect(lost.length).toBeGreaterThan(5);
  for (const s of lost) expect(world.chronicle.all.some((c) => c.kind === "ruin" && c.cell === s.cell && c.year === s.ended)).toBe(true);
});
