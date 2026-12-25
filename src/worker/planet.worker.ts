import { buildRelief, type ReliefData } from "../render/relief";
import { growPlanet, type Planet } from "../sim/planet";
import { buffersOf } from "./transfer";

export type PlanetMessage = { kind: "progress"; stage: string; share: number } | { kind: "planet"; planet: Planet; relief: ReliefData };

const send = (message: PlanetMessage, transfer: ArrayBuffer[] = []) => self.postMessage(message, { transfer });

self.onmessage = ({ data: seed }: MessageEvent<string>) => {
  const planet = growPlanet(seed, (stage, share) => send({ kind: "progress", stage: share < 1 ? stage : "Settling the rivers", share: share * 0.96 }));
  const message = { kind: "planet" as const, planet, relief: buildRelief(planet) };
  send(message, buffersOf(message));
};
