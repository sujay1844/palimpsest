import { nameAt, peopleIn, turnOf } from "../sim/people";
import type { Atlas } from "./atlas";
import { h } from "./dom";
import type { Store } from "./store";
import type { Vec3, View } from "./view";

const POOL = 90;

/** Names on the globe: the largest places first, with nothing allowed to overlap. */
export function labels(atlas: Atlas, store: Store, view: View): HTMLElement {
  const layer = h("div.labels"), { history, water, terrain, chronicle } = atlas.world;
  const pool = Array.from({ length: POOL }, () => { const el = h("button.label"); el.style.display = "none"; layer.append(el); return el; });
  interface Mark { p: Vec3; height: number; text: string; weight: number; kind: string; pick: () => void }
  let marks: Mark[] = [];

  const rebuild = (year: number) => {
    const turn = turnOf(year);
    const towns = history.settlements.filter((s) => peopleIn(s, year) > 0).map((s): Mark => ({
      p: s.site, height: Math.max(0, terrain.elevation[s.cell]!), text: atlas.name(s, year), weight: s.population[turn]!, pick: () => store.set({ selected: { kind: "town", id: s.id } }),
      kind: history.polities[s.polity[turn]!]?.capital === s.id ? "capital" : s.population[turn]! > 30_000 ? "city" : "town",
    }));
    const rivers = [...history.riverNames].filter(([, n]) => n[0]!.year <= year).map(([id, names]): Mark => {
      const r = water.rivers[id]!, cell = r.cells[r.cells.length >> 1]!;
      return { p: atlas.position(cell), height: terrain.elevation[cell]!, text: nameAt(names, year)!.text, weight: r.discharge * r.cells.length * 0.35, kind: "river", pick: () => store.set({ selected: { kind: "cause", id: r.cause } }) };
    });
    const ranges = [...history.rangeNames].filter(([, n]) => n[0]!.year <= year).map(([id, names]): Mark => {
      const cell = highest(id);
      return { p: atlas.position(cell), height: terrain.elevation[cell]!, text: nameAt(names, year)!.text, weight: 60_000, kind: "range", pick: () => store.set({ selected: { kind: "cause", id } }) };
    });
    marks = [...towns, ...rivers, ...ranges].sort((a, b) => b.weight - a.weight);
  };
  const peaks = new Map<number, number>();
  const highest = (range: number): number => {
    if (peaks.size === 0) terrain.cause.forEach((id, c) => {
      if (terrain.elevation[c]! > (terrain.elevation[peaks.get(id) ?? -1] ?? 0)) peaks.set(id, c);
    });
    return peaks.get(range) ?? chronicle.all[range]!.cell;
  };

  store.subscribe((now, before) => { if (now.year !== before.year || marks.length === 0) rebuild(now.year); });
  view.onFrame(() => {
    const { altitude } = view, floor = altitude > 1_500_000 ? 60_000 : altitude > 500_000 ? 18_000 : altitude > 120_000 ? 4000 : 0;
    const placed: [number, number, number][] = [];
    let used = 0;
    for (const m of marks) {
      if (used === POOL || m.weight < floor) break;
      const at = view.project(m.p, m.height), half = 6 + m.text.length * 4;
      if (!at.visible || at.x < 0 || at.y < 0 || at.x > innerWidth || at.y > innerHeight) continue;
      if (placed.some(([x, y, w]) => Math.abs(y - at.y) < 19 && Math.abs(x - at.x) < w + half)) continue;
      placed.push([at.x, at.y, half]);
      const el = pool[used++]!;
      if (el.textContent !== m.text) el.textContent = m.text;
      if (el.dataset.kind !== m.kind) el.dataset.kind = m.kind;
      el.onclick = m.pick;
      el.style.display = "";
      el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
    for (; used < POOL && pool[used]!.style.display === ""; used++) pool[used]!.style.display = "none";
  });
  return layer;
}
