import { Chronicle } from "../core/causes";
import { Grid } from "../core/grid";
import { Rng } from "../core/rng";
import { COARSE_LEVEL } from "../sim/scale";
import { simulateTectonics, type TectonicFrame } from "../sim/tectonics";
import { buffersOf } from "./transfer";

export interface DriftMessage { pos: Float64Array; frames: TectonicFrame[] }

/** Runs only the tectonics, alongside the full simulation, so the drift can be watched while the climate settles. */
self.onmessage = ({ data: seed }: MessageEvent<string>) => {
  const chronicle = new Chronicle(), origin = chronicle.record({ kind: "origin", year: -4_500_000_000, cell: -1, because: [], title: "", text: "" });
  const { grid, frames } = simulateTectonics(new Grid(COARSE_LEVEL), new Rng(seed).fork("tectonics"), chronicle, origin);
  const message: DriftMessage = { pos: grid.pos, frames };
  self.postMessage(message, { transfer: buffersOf(message) });
};
