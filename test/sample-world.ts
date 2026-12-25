import { Rng } from "../src/core/rng";
import { simulateHistory } from "../src/sim/history";
import { growPlanet } from "../src/sim/planet";
import { StubNamer } from "./stub-namer";

export function run() {
  const planet = growPlanet("a", undefined, 6, 5);
  return { planet, h: simulateHistory(planet, new StubNamer(), new Rng("h")) };
}
