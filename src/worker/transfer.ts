import { Chronicle } from "../core/causes";
import { Grid } from "../core/grid";
import type { Planet } from "../sim/planet";

/** Every distinct buffer reachable from a value, ready to hand over instead of copy. */
export function buffersOf(value: unknown, found = new Set<ArrayBuffer>(), seen = new Set<object>()): ArrayBuffer[] {
  if (typeof value !== "object" || value === null || seen.has(value)) return [...found];
  seen.add(value);
  if (ArrayBuffer.isView(value)) { if (value.buffer instanceof ArrayBuffer) found.add(value.buffer); return [...found]; }
  for (const part of value instanceof Map ? value.values() : Object.values(value)) buffersOf(part, found, seen);
  return [...found];
}

/** Messages lose their classes on the way; this gives them back. */
export const reviveGrid = (grid: Grid): Grid => Object.setPrototypeOf(grid, Grid.prototype);

export function revivePlanet<T extends Planet>(planet: T): T {
  reviveGrid(planet.grid);
  reviveGrid(planet.tectonics.grid);
  Object.setPrototypeOf(planet.chronicle, Chronicle.prototype);
  return planet;
}
