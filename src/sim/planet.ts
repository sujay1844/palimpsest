import { Chronicle } from "../core/causes";
import { Grid } from "../core/grid";
import { Rng } from "../core/rng";
import { simulateClimate, type Climate } from "./climate";
import { traceRivers, type Hydrology } from "./rivers";
import { COARSE_LEVEL, FINE_LEVEL } from "./scale";
import { simulateTectonics, type Tectonics } from "./tectonics";
import { carveTerrain, type Terrain } from "./terrain";

/** The physical world, complete before any people appear. Per-cell arrays are indexed by `grid` cell. */
export interface Planet {
  seed: string;
  grid: Grid;
  chronicle: Chronicle;
  tectonics: Tectonics;
  terrain: Terrain;
  climate: Climate;
  water: Hydrology;
}

export type Progress = (stage: string, share: number) => void;

export function growPlanet(seed: string, progress: Progress = () => {}, level = FINE_LEVEL, coarse = COARSE_LEVEL): Planet {
  const rng = new Rng(seed), chronicle = new Chronicle();
  const origin = chronicle.record({
    kind: "origin", year: -4_500_000_000, cell: -1, because: [], title: "The planet forms",
    text: "Dust and rock circling a young star fell together, melted, and began to cool.",
  });
  progress("Laying the grid", 0);
  const grid = new Grid(level);
  progress("Moving the plates", 0.05);
  const tectonics = simulateTectonics(new Grid(coarse), rng.fork("tectonics"), chronicle, origin);
  progress("Carving the valleys", 0.5);
  const terrain = carveTerrain(grid, tectonics, rng.fork("terrain"));
  progress("Turning the winds", 0.65);
  const climate = simulateClimate(grid, terrain, rng.fork("climate"));
  progress("Filling the rivers", 0.95);
  const water = traceRivers(grid, terrain, climate, chronicle);
  progress("The planet is ready", 1);
  return { seed, grid, chronicle, tectonics, terrain, climate, water };
}
