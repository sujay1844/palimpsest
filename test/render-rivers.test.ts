import { expect, test } from "bun:test";
import { riverWidth } from "../src/render/channels";
import { buildRelief, Relief } from "../src/render/relief";
import { growPlanet } from "../src/sim/planet";

const planet = growPlanet("palimpsest"), data = buildRelief(planet), relief = new Relief(planet.grid, data), { channels } = data, count = channels.level.length;
const joined = (s: number) => channels.river[s] === channels.river[s + 1];
const segments = Array.from({ length: count - 1 }, (_, s) => s).filter(joined);
const at = (s: number) => [channels.point[s * 3]!, channels.point[s * 3 + 1]!, channels.point[s * 3 + 2]!] as const;

test("rivers never narrow on the way down", () => {
  expect([0, 1, 10, 100, 1000, 10000].map(riverWidth)).toEqual([0, 1, 10, 100, 1000, 10000].map(riverWidth).sort((a, b) => a - b));
  // Courses are laid from the mouth up.
  const narrowing = segments.filter((s) => channels.halfWidth[s]! < channels.halfWidth[s + 1]! - 1e-3);
  expect(narrowing.length).toBe(0);
});

test("rivers never run uphill", () => {
  expect(segments.filter((s) => channels.level[s]! > channels.level[s + 1]! + 1e-3).length).toBe(0);
});

test("there is water in the middle of every wide channel, and none well away from its banks", () => {
  const wide = segments.filter((s, k) => channels.halfWidth[s]! > 12 && k % 5 === 0);
  expect(wide.length).toBeGreaterThan(100);
  expect(wide.filter((s) => !relief.isWater(...at(s))).length).toBe(0);
  const beside = wide.filter((s) => {
    const [x, y, z] = at(s), [a, b, c] = at(s + 1), d = [b * z - c * y, c * x - a * z, a * y - b * x], l = Math.hypot(...d), off = (channels.halfWidth[s]! * 1.6 + 30) / 1e6;
    const p = [x + (d[0]! / l) * off, y + (d[1]! / l) * off, z + (d[2]! / l) * off], m = Math.hypot(...p);
    return relief.isWater(p[0]! / m, p[1]! / m, p[2]! / m);
  });
  expect(beside.length / wide.length).toBeLessThan(0.2);
});

test("sea and lakes are water, and the middle of a dry cell is not", () => {
  const { grid, terrain: { elevation }, water } = planet, p = (c: number) => [grid.pos[c * 3]!, grid.pos[c * 3 + 1]!, grid.pos[c * 3 + 2]!] as const;
  const cells = Array.from({ length: grid.count }, (_, c) => c).filter((c) => c % 7 === 0), onRiver = new Set(water.rivers.flatMap((r) => r.cells));
  expect(cells.filter((c) => elevation[c]! <= 0 && !relief.isWater(...p(c))).length).toBe(0);
  const dry = cells.filter((c) => elevation[c]! > 0 && !(water.lake[c]! > 0) && !onRiver.has(c));
  expect(dry.filter((c) => relief.isWater(...p(c))).length / dry.length).toBeLessThan(0.01);
});
