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

function sourceLink(): HTMLElement {
  const link = h("a.source", { href: "https://github.com/sujay1844/palimpsest", target: "_blank", rel: "noopener", title: "Source on GitHub", ariaLabel: "Palimpsest on GitHub (opens in a new tab)" });
  link.innerHTML = `<svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>`;
  return link;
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
    search(atlas, store, view), inspector(atlas, store, view, etymology), sourceLink(), timeline(atlas, store, view), tour(atlas, store, view, canvas));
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
