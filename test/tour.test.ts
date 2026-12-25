import { expect, test } from "bun:test";
import { FIRST_YEAR, LAST_YEAR } from "../src/sim/people";
import { growWorld } from "../src/sim/world";
import { Atlas } from "../src/ui/atlas";
import { composeTour } from "../src/ui/tour";

for (const seed of ["palimpsest", "tennica"]) test(`the world of "${seed}" tells a story from the first crust to tonight`, () => {
  const stops = composeTour(new Atlas(growWorld(seed, undefined, 6, 5)));
  expect(stops.length).toBeGreaterThanOrEqual(8);
  expect(stops[0]!.year).toBeLessThan(-1e8);
  expect(stops[stops.length - 1]!.year).toBe(LAST_YEAR);
  for (const { title, text, at, year, until = year } of stops) {
    expect(`${title} ${text}`).not.toMatch(/undefined|NaN|null/);
    expect(Math.hypot(...at)).toBeCloseTo(1, 5);
    expect(until).toBeGreaterThanOrEqual(year);
    expect(until < -1e6 || until >= FIRST_YEAR).toBe(true);
  }
});
