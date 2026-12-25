import { RADIUS, type Relief } from "../render/relief";
import { along, compass, dot, unit, type Vec } from "../render/vec";
import { metresApart, type Works } from "../render/works";
import type { Biome } from "../sim/climate";
import type { Settlement } from "../sim/people";
import { planTown, type Road } from "./plan";
import { shapeTown, type TownShape } from "./scene";

const ROAD_REACH = 6000;

/** Plans a town on its real ground, along its real roads, and shapes every building it ever had. */
export function surveyTown(town: Settlement, relief: Relief, works: Works, biome: Biome): TownShape {
  const { site } = town, { east, north } = compass(site);
  const at = (x: number, y: number): Vec => unit(along(along(site, east, x / RADIUS), north, y / RADIUS)), height = (x: number, y: number) => relief.heightAt(...at(x, y));
  const plan = planTown(town, roadsOf(site, relief, works, east, north), {
    wet: (x, y) => relief.isWater(...at(x, y)),
    slope: (x, y) => { const h = height(x, y); return Math.hypot(height(x + 12, y) - h, height(x, y + 12) - h) / 12; },
  }, relief.data.seed);
  // The town is flat and the planet is not, so far buildings sit a little lower.
  return shapeTown(town, plan, (x, y) => height(x, y) - (x * x + y * y) / (2 * RADIUS), biome);
}

/** Every road that starts at, ends at or passes through a site, as paths leading out of it. */
function roadsOf(site: Vec, { grid }: Relief, { roads: { first, segment, run, point } }: Works, east: Vec, north: Vec): Road[] {
  const cell = grid.nearest(...site), nearest = new Map<number, { s: number; far: number }>();
  for (let k = first[cell]!; k < first[cell + 1]!; k++) for (const s of [segment[k]!, segment[k]! + 1]) {
    const far = metresApart(point.subarray(s * 3, s * 3 + 3), site);
    if (far < (nearest.get(run[s]!)?.far ?? 90)) nearest.set(run[s]!, { s, far });
  }
  return [...nearest].flatMap(([id, { s }]) => [1, -1].map((step) => {
    const path: Road = [];
    for (let i = s + step; run[i] === id; i += step) {
      const away = along(point.subarray(i * 3, i * 3 + 3), site, -1);
      path.push([dot(away, east) * RADIUS, dot(away, north) * RADIUS]);
      if (Math.hypot(...path[path.length - 1]!) > ROAD_REACH) break;
    }
    return path;
  })).filter((path) => path.length > 1);
}
