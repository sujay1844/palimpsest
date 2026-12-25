import type { Cause } from "../core/causes";
import { FIRST_YEAR, peopleIn, turnOf, YEARS_PER_TURN, type Settlement } from "../sim/people";
import type { Atlas } from "./atlas";
import { ago, count, h } from "./dom";
import type { Store } from "./store";
import type { View } from "./view";
import { whyPanel } from "./why";

/** Extra detail the language engine can give about a name. */
export type Etymologist = (town: Settlement, year: number) => HTMLElement | null;

export function inspector(atlas: Atlas, store: Store, view: View, etymology: Etymologist): HTMLElement {
  const panel = h("aside.inspector"), { world } = atlas, { history, chronicle } = world;
  const visit = (cause: Cause) => {
    if (cause.cell < 0) return void view.flyTo([0.35, 0.4, 0.85], 2_600_000);
    // The timeline flies to orbit on its own when time runs deep, so this flight has to come last.
    store.set({ playing: false, year: cause.year >= FIRST_YEAR || cause.year < -1e6 ? cause.year : FIRST_YEAR });
    void view.approach(atlas.position(cause.cell), cause.year < -1e6 ? 1_500_000 : cause.year < FIRST_YEAR ? 90_000 : 14_000, 0, cause.year < -1e6 ? -Math.PI / 2 : -0.9);
  };

  const town = (t: Settlement, year: number) => {
    const turn = turnOf(year), alive = peopleIn(t, year) > 0, realm = history.polities[t.polity[turn]!], people = history.peoples[t.people[turn]!], faith = history.faiths[t.faith[turn]!];
    const status = alive ? `${count(t.population[turn]!)} people` : year < t.founded ? "not yet founded" : `in ruins since ${ago(t.ended!)}`;
    const past = t.monuments.filter((m) => m.year <= year);
    return [
      h("header", {}, h("h2", {}, atlas.name(t, year)), h("p.status", {}, status)),
      sparkline(t, year, (y) => store.set({ year: y })),
      h("dl", {},
        ...fact("Founded", ago(t.founded)),
        ...(realm ? fact("Ruled by", h("button.link", { onclick: () => store.set({ selected: { kind: "realm", id: realm.id } }) }, realm.name)) : []),
        ...(people && year >= t.founded ? fact("Home of", `the ${people.name}`) : []), ...(alive ? fact("Prays to", faith?.name ?? "the old local gods") : []),
        ...(past.length > 0 ? fact("Built", h("span", {}, ...past.map((m) => h("button.link", { onclick: () => store.set({ selected: { kind: "cause", id: m.cause } }) }, m.name)))) : []),
        ...(t.burned.some((y) => y <= year) ? fact("Burned", t.burned.filter((y) => y <= year).map(ago).join(", ")) : [])),
      h("button.visit", { onclick: () => { store.set({ year: atlas.yearToSee({ kind: "town", id: t.id }, year) }); void view.approach(t.site, 420, 0.4, -0.3); } }, "Walk its streets"),
      etymology(t, year),
    ];
  };

  const realm = (id: number, year: number) => {
    const r = history.polities[id]!, turn = turnOf(year), towns = history.settlements.filter((s) => s.polity[turn] === id && peopleIn(s, year) > 0);
    const largest = [...towns].sort((a, b) => b.population[turn]! - a.population[turn]!).slice(0, 6);
    return [
      h("header", {}, h("h2", {}, r.name), h("p.status", {}, towns.length > 0 ? `${towns.length} towns, ${count(towns.reduce((s, t) => s + t.population[turn]!, 0))} people` : year < r.founded ? "not yet founded" : "no more than a memory")),
      h("dl", {}, ...fact("Rose", ago(r.founded)), ...(r.ended !== null ? fact("Fell", ago(r.ended)) : [])),
      h("div.towns", {}, ...largest.map((t) => h("button.link", { onclick: () => { store.set({ selected: { kind: "town", id: t.id } }); void view.approach(t.site, 14_000, 0, -0.9); } }, `${atlas.name(t, year)}, ${count(t.population[turn]!)}`))),
    ];
  };

  const event = ({ title, year }: Cause) => [h("header", {}, h("h2", {}, title), h("p.status", {}, ago(year)))];
  const facts = h("div.facts"), reasons = h("div.reasons");
  // A button replaced while it is held down never hears the click.
  let held = false;
  panel.addEventListener("pointerdown", () => { held = true; });
  for (const end of ["pointerup", "pointercancel"]) document.addEventListener(end, () => { held = false; });
  panel.append(h("button.close", { onclick: () => store.set({ selected: null }), title: "Close" }, "×"), facts, reasons);
  store.subscribe(({ selected, year }, before) => {
    panel.classList.toggle("open", selected !== null);
    if (!selected || (selected === before.selected && year === before.year && facts.childElementCount > 0)) return;
    if (held && selected === before.selected) return;
    const { kind, id } = selected;
    facts.replaceChildren(...(kind === "town" ? town(atlas.town(id), year) : kind === "realm" ? realm(id, year) : event(chronicle.all[id]!)).filter((b): b is HTMLElement => b !== null));
    if (selected === before.selected) return;
    // The reasons never change with the year, so they keep their place while time moves.
    reasons.replaceChildren(whyPanel(world, kind === "town" ? atlas.town(id).cause : kind === "realm" ? history.polities[id]!.cause : id, visit));
    panel.scrollTop = 0;
  });
  return panel;
}

const fact = (label: string, value: Node | string) => [h("dt", {}, label), h("dd", {}, value)];

function sparkline(t: Settlement, year: number, seek: (year: number) => void): HTMLElement {
  const W = 300, H = 54, canvas = h("canvas.spark", { width: W * 2, height: H * 2, title: "Population through time" }), g = canvas.getContext("2d")!;
  const peak = Math.max(...t.population), n = t.population.length, x = (turn: number) => (turn / (n - 1)) * W, y = (p: number) => H - 2 - Math.sqrt(p / peak) * (H - 8);
  g.scale(2, 2);
  g.beginPath(); g.moveTo(0, H);
  t.population.forEach((p, i) => g.lineTo(x(i), y(p)));
  g.lineTo(W, H); g.fillStyle = "rgba(214,178,112,.28)"; g.fill(); g.strokeStyle = "#d6b270"; g.stroke();
  for (const fire of t.burned) { g.fillStyle = "#e0603c"; g.fillRect(x(turnOf(fire)) - 1, 0, 2, H); }
  g.fillStyle = "#fff"; g.fillRect(x(turnOf(year)) - 0.5, 0, 1, H);
  canvas.onclick = (e) => seek(FIRST_YEAR + Math.round((e.offsetX / canvas.clientWidth) * (n - 1)) * YEARS_PER_TURN);
  return canvas;
}
