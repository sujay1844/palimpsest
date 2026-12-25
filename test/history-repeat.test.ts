import { expect, test } from "bun:test";
import { run } from "./sample-world";

const { planet, h } = run();

test("the same seed lives through the same history", () => {
  const again = run();
  expect(again.h.settlements.map((s) => [s.cell, s.names, s.population.at(-1)])).toEqual(h.settlements.map((s) => [s.cell, s.names, s.population.at(-1)]));
  expect(again.planet.chronicle.all.length).toBe(planet.chronicle.all.length);
});
