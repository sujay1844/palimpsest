import type { Atlas } from "./atlas";
import { h } from "./dom";
import type { Selection, Store } from "./store";
import type { Vec3, View } from "./view";

interface Entry { text: string; note: string; weight: number; select: NonNullable<Selection>; at: Vec3; altitude: number }

/** Finds towns by any name they ever had, and realms, rivers and famous events. */
export function search(atlas: Atlas, store: Store, view: View): HTMLElement {
  const { history, chronicle, water } = atlas.world;
  const entries: Entry[] = [
    ...history.settlements.flatMap((s) => [...new Set(s.names.map((n) => n.text))].map((text, i, all): Entry => ({
      text, note: i === all.length - 1 ? (s.ended === null ? "town" : "ruin") : `now ${all[all.length - 1]}`, weight: Math.max(...s.population), select: { kind: "town", id: s.id }, at: s.site, altitude: 14_000 }))),
    ...history.polities.map((r): Entry => ({ text: r.name, note: r.ended === null ? "realm" : "fallen realm", weight: 50_000, select: { kind: "realm", id: r.id }, at: atlas.town(r.capital).site, altitude: 400_000 })),
    ...[...history.riverNames].map(([id, n]): Entry => ({ text: n[n.length - 1]!.text, note: "river", weight: water.rivers[id]!.discharge * 20, select: { kind: "cause", id: water.rivers[id]!.cause }, at: atlas.position(water.rivers[id]!.cells[0]!), altitude: 120_000 })),
    ...chronicle.all.filter((c) => ["faith", "eruption", "plague", "invention", "monument"].includes(c.kind)).map((c): Entry => ({ text: c.title, note: c.kind, weight: 20_000, select: { kind: "cause", id: c.id }, at: atlas.position(c.cell), altitude: 40_000 })),
  ].sort((a, b) => b.weight - a.weight);
  const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), keys = entries.map((e) => plain(e.text));
  const input = h("input", { type: "search", placeholder: "Find a town, realm, river or event" }), results = h("div.results");
  const go = (e: Entry) => { store.set({ selected: e.select, year: atlas.yearToSee(e.select, store.state.year) }); void view.approach(e.at, e.altitude, 0, e.altitude > 3e5 ? -Math.PI / 2 : -0.8); results.replaceChildren(); input.blur(); };
  let shown: Entry[] = [];
  input.oninput = () => {
    const q = plain(input.value.trim());
    shown = q ? entries.filter((_, i) => keys[i]!.includes(q)).sort((a, b) => Number(plain(b.text).startsWith(q)) - Number(plain(a.text).startsWith(q))).slice(0, 8) : [];
    results.replaceChildren(...shown.map((e) => h("button", { onclick: () => go(e) }, e.text, h("span", {}, e.note))));
  };
  input.onkeydown = (e) => { if (e.key === "Enter" && shown[0]) go(shown[0]); if (e.key === "Escape") { e.stopPropagation(); shown = []; input.value = ""; results.replaceChildren(); input.blur(); } };
  return h("div.search", {}, input, results);
}
