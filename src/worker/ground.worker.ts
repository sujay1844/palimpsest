import type { TownShape } from "../city/scene";
import { surveyTown } from "../city/survey";
import type { Grid } from "../core/grid";
import { MEADOW_LEVEL, plantGrove, sowMeadow, type Grove } from "../render/grove";
import { paintFace, paintVolume, Places, type FaceMaps } from "../render/maps";
import { buildPatch, type PatchData, type PatchKey } from "../render/patch";
import { Relief, type ReliefData } from "../render/relief";
import type { Works } from "../render/works";
import { BIOMES, type Climate } from "../sim/climate";
import type { Settlement } from "../sim/people";
import { buffersOf, reviveGrid } from "./transfer";

/** Jobs the ground crew can do, and what each returns. */
export interface Jobs {
  patch: { order: PatchKey; result: PatchData };
  grove: { order: PatchKey; result: Grove };
  face: { order: number; result: FaceMaps };
  town: { order: Settlement; result: TownShape };
  volume: { order: string; result: Uint8Array<ArrayBuffer> };
}
export type Setup = { grid: Grid; relief: ReliefData; climate: Climate; works: Works };
export type Order = { [K in keyof Jobs]: { id: number; job: K; order: Jobs[K]["order"] } }[keyof Jobs];

let relief: Relief, places: Places, works: Works, climate: Climate;

function work(order: Order): Jobs[keyof Jobs]["result"] {
  switch (order.job) {
    case "patch": return buildPatch(relief, works, order.order);
    case "grove": return (order.order.level === MEADOW_LEVEL ? sowMeadow : plantGrove)(relief, places, order.order);
    case "face": return paintFace(places, order.order);
    case "town": return surveyTown(order.order, relief, works, BIOMES[climate.biome[order.order.cell]!]!);
    case "volume": return paintVolume(order.order);
  }
}

self.onmessage = ({ data }: MessageEvent<Setup | Order>) => {
  if ("grid" in data) {
    relief = new Relief(reviveGrid(data.grid), data.relief);
    places = new Places(relief, data.climate);
    ({ works, climate } = data);
    return;
  }
  const result = work(data);
  self.postMessage({ id: data.id, result }, { transfer: buffersOf(result) });
};
