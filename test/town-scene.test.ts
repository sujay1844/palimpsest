import { expect, test } from "bun:test";
import { planTown, type Road, type Site } from "../src/city/plan";
import { shapeTown } from "../src/city/scene";
import { sampleTown } from "./sample-town";

const river: Site = { wet: (_, y) => Math.abs(y - 140) < 22, slope: () => 0.05 }, town = sampleTown(20_000);
const roads = [0.3, 2.2, 4.1].map((a): Road => Array.from({ length: 80 }, (_, i) => [Math.cos(a) * (i + 1) * 70, Math.sin(a) * (i + 1) * 70]));
const plan = planTown(town, roads, river, "s"), { lots, solid } = shapeTown(town, plan, (x) => 100 + x * 0.01, "temperate");

test("every building, wall and monument becomes finite geometry sitting on the ground", () => {
  expect(lots.reduce((s, l) => s + l.count, 0)).toBe(plan.buildings.length);
  for (const { array } of [...lots.flatMap((l) => Object.values(l.each)), ...Object.values(solid!)]) expect(array.every(Number.isFinite)).toBe(true);
  for (const { count, each } of lots) for (let i = 0; i < count; i++) expect(each.aPlace!.array[i * 4 + 1]).toBeCloseTo(100 + each.aPlace!.array[i * 4]! * 0.01, 3);
});
