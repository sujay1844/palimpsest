import type { World } from "../sim/people";
import { Atlas } from "./atlas";
import { h } from "./dom";
import { inspector, type Etymologist } from "./inspector";
import { labels } from "./labels";
import { search } from "./search";
import { Store } from "./store";
import "./style.css";
import { timeline } from "./timeline";
import { tour } from "./tour";
import type { View } from "./view";

export { Store } from "./store";

/** Shows the seed, and grows another world from any other. */
function nursery({ seed, history: { settlements } }: World): HTMLElement {
  const name = h("input", { value: seed, title: "Type any word to grow another world", spellcheck: false, size: Math.max(6, seed.length) });
  const grow = (word: string) => { location.search = new URLSearchParams({ seed: word }).toString(); };
  // The next world takes its name from a town in this one.
  const other = () => { const { names } = settlements[Math.floor(Math.random() * settlements.length)]!; grow(names[names.length - 1]!.text.toLowerCase()); };
  return h("form.seed", { onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) grow(name.value.trim()); } }, "the world grown from ", name, h("button", { type: "button", onclick: other }, "another"));
}

/** Keeps the chosen hour wherever the camera goes, easing the sun round rather than jumping. */
function followSun(store: Store, view: View): void {
  let moving = false;
  view.onFrame((dt) => {
    const now = view.localTime, gap = ((((store.state.hour - now) % 24) + 36) % 24) - 12;
    moving = Math.abs(gap) > (moving ? 0.004 : 0.08);
    if (moving) view.setLocalTime(now + gap * Math.min(1, dt * 4));
  });
}

/** Lays the interface over a running view. */
export function startUi(root: HTMLElement, canvas: HTMLCanvasElement, view: View, world: World, etymology: Etymologist = () => null): Store {
  const atlas = new Atlas(world), store = new Store();
  root.append(labels(atlas, store, view), h("header.masthead", {}, h("h1", {}, "Palimpsest"), nursery(world)),
    search(atlas, store, view), inspector(atlas, store, view, etymology), timeline(atlas, store, view), tour(atlas, store, view, canvas));
  followSun(store, view);

  let down: [number, number] | null = null;
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const p = view.pick(e.clientX, e.clientY);
    if (!p) return;
    const cell = world.grid.nearest(...p), town = atlas.townOf(cell, store.state.year);
    if (town) return store.set({ selected: { kind: "town", id: town.id } });
    if (world.terrain.elevation[cell]! < 0) return store.set({ selected: null });
    const river = world.water.riverAt[cell]!, id = river >= 0 ? world.water.rivers[river]!.cause : world.terrain.cause[cell]!;
    store.set({ selected: { kind: "cause", id } });
  });
  return store;
}
