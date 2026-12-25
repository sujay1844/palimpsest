import { Chronicle } from "../core/causes";
import { Grid } from "../core/grid";
import type { Planet } from "../sim/planet";

/** Every distinct buffer reachable from a value, ready to hand over instead of copy. */
export function buffersOf(value: unknown): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>(), seen = new Set<object>();
  const visit = (v: unknown): void => {
    if (typeof v !== "object" || v === null || seen.has(v)) return;
    seen.add(v);
    if (ArrayBuffer.isView(v)) { if (v.buffer instanceof ArrayBuffer) found.add(v.buffer); return; }
    for (const part of v instanceof Map ? v.values() : Object.values(v)) visit(part);
  };
  visit(value);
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
