import type { Progress } from "../sim/planet";
import type { DriftMessage } from "./drift.worker";
import DriftWorker from "./drift.worker?worker";
import type { Grown, PlanetMessage } from "./planet.worker";
import PlanetWorker from "./planet.worker?worker";
import { revivePlanet } from "./transfer";

/** Grows a world off the main thread. */
export function growInWorker(seed: string, progress: Progress = () => {}): Promise<Grown> {
  const worker = new PlanetWorker();
  return new Promise<Grown>((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message));
    worker.onmessage = ({ data }: MessageEvent<PlanetMessage>) => {
      if (data.kind === "progress") return progress(data.stage, data.share);
      resolve({ world: revivePlanet(data.world), relief: data.relief, works: data.works });
    };
    worker.postMessage(seed);
  }).finally(() => worker.terminate());
}

/** The moving continents, computed separately so they arrive before the finished planet does. */
export function watchDrift(seed: string): Promise<DriftMessage> {
  const worker = new DriftWorker();
  return new Promise<DriftMessage>((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message));
    worker.onmessage = ({ data }: MessageEvent<DriftMessage>) => resolve(data);
    worker.postMessage(seed);
  }).finally(() => worker.terminate());
}
