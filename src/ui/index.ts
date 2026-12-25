import type { World } from "../sim/people";
import { Atlas } from "./atlas";
import { h } from "./dom";
import { inspector, type Etymologist } from "./inspector";
import { labels } from "./labels";
import { search } from "./search";
import { Store } from "./store";
import "./style.css";
import { timeline } from "./timeline";
import type { View } from "./view";

export { Store } from "./store";

/** Lays the interface over a running view. */
export function startUi(root: HTMLElement, canvas: HTMLCanvasElement, view: View, world: World, etymology: Etymologist = () => null): Store {
  const atlas = new Atlas(world), store = new Store();
  root.append(labels(atlas, store, view), h("header.masthead", {}, h("h1", {}, "Palimpsest"), h("p", {}, `the world grown from “${world.seed}”`)),
    search(atlas, store, view), inspector(atlas, store, view, etymology), timeline(atlas, store, view));

  let down: [number, number] | null = null;
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const p = view.pick(e.clientX, e.clientY);
    if (!p) return;
    const cell = world.grid.nearest(...p), town = atlas.townOf(cell, store.state.year);
    if (town) return store.set({ selected: { kind: "town", id: town.id } });
    const river = world.water.riverAt[cell]!, id = river >= 0 ? world.water.rivers[river]!.cause : world.terrain.cause[cell]!;
    store.set({ selected: { kind: "cause", id } });
  });
  return store;
}
