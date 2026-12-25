import { siteTowns } from "../city/siting";
import { buildRelief, Relief, type ReliefData } from "../render/relief";
import { layWorks, type Works } from "../render/works";
import type { World } from "../sim/people";
import { growWorld } from "../sim/world";
import { buffersOf } from "./transfer";

export interface Grown { world: World; relief: ReliefData; works: Works }
export type PlanetMessage = { kind: "progress"; stage: string; share: number } | ({ kind: "world" } & Grown);

const send = (message: PlanetMessage, transfer: ArrayBuffer[] = []) => self.postMessage(message, { transfer });

/** Grows a world, then beds its towns and roads into the ground as it will be drawn. */
function grow(seed: string): Grown {
  const world = growWorld(seed, (stage, share) => send({ kind: "progress", stage, share: share * 0.95 }));
  send({ kind: "progress", stage: "Treading the roads", share: 0.95 });
  const relief = buildRelief(world), history = { ...world.history, settlements: siteTowns(world.history.settlements, new Relief(world.grid, relief)) };
  return { world: { ...world, history }, relief, works: layWorks(seed, world.grid, history) };
}

self.onmessage = ({ data: seed }: MessageEvent<string>) => {
  const message = { kind: "world" as const, ...grow(seed) };
  send(message, buffersOf(message));
};
