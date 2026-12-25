import type { Cause } from "../core/causes";
import { BIOMES, type Biome } from "../sim/climate";
import { FIRST_YEAR, LAST_YEAR, peopleIn, turnOf, YEARS_PER_TURN, type Settlement } from "../sim/people";
import type { Atlas } from "./atlas";
import { count, h } from "./dom";
import type { Layer, State, Store } from "./store";
import type { Vec3, View } from "./view";

export interface Stop {
  title: string;
  text: string;
  at: Vec3;
  /** Metres from the camera to the place. */
  distance: number;
  pitch: number;
  year: number;
  /** Year the clock runs on to while the stop is on show. */
  until?: number;
  layer?: Layer;
  /** Local hour at the start and end of the stop. */
  hours?: [number, number];
}

const DOWN = -Math.PI / 2, ORBIT = 1.6e6, SWEEP_SECONDS = 11, TURN_RATE = 0.022;
/** Kinds of cause worth a stop of their own, and what to call them afterwards. */
const MAKERS: Partial<Record<Cause["kind"], string>> = { rift: "a rift", collision: "a collision", range: "the mountains", river: "a river", climate: "the rains" };

/** Keys that fly the camera. */
const STEERING = /^(Key[WASDQECG]|Arrow)/;
const BLEAK = new Set<Biome>(["ice", "tundra", "boreal", "alpine", "desert", "cold desert"]);

const peak = (t: Settlement) => t.population.reduce((a, b) => Math.max(a, b), 0);

/** The living city with the richest tale: many kinds of cause beneath it, a name that has changed, and green land around it. */
function hero(atlas: Atlas): Settlement {
  const { chronicle, history, climate } = atlas.world, people = (t: Settlement) => peopleIn(t, LAST_YEAR);
  const largest = history.settlements.filter((t) => people(t) > 0).sort((a, b) => people(b) - people(a)).slice(0, 12);
  const richness = (t: Settlement) => new Set(chronicle.why(t.cause).map((c) => c.kind)).size * 3 + new Set(t.names.map((n) => n.text)).size + Math.min(3, t.monuments.length) + (BLEAK.has(BIOMES[climate.biome[t.cell]!]!) ? 0 : 6);
  return largest.reduce((best, t) => (richness(t) > richness(best) ? t : best));
}

/** The realm that held a town when it was at its widest, and when that was. */
function widest(atlas: Atlas, town: Settlement): { id: number; year: number; towns: Settlement[] } | null {
  const { settlements } = atlas.world.history;
  let best: { id: number; year: number; towns: Settlement[] } | null = null;
  for (let year = town.founded; year <= LAST_YEAR; year += YEARS_PER_TURN * 10) {
    const turn = turnOf(year), id = town.polity[turn]!, towns = id < 0 ? [] : settlements.filter((t) => t.polity[turn] === id && t.population[turn]! > 0);
    if (towns.length > (best?.towns.length ?? 1)) best = { id, year, towns };
  }
  return best;
}

const centre = (towns: Settlement[]): Vec3 => {
  const sum = towns.reduce(([x, y, z], { site }) => [x + site[0], y + site[1], z + site[2]], [0, 0, 0]), l = Math.hypot(...(sum as Vec3));
  return sum.map((v) => v / l) as Vec3;
};

/** One city's whole "why?" told forwards, from the first crust to tonight's lamps. */
export function composeTour(atlas: Atlas): Stop[] {
  const { chronicle, history, tectonics: { frames } } = atlas.world, town = hero(atlas), { site } = town;
  const chain = chronicle.why(town.cause).reverse(), first = town.names[0]!, last = town.names[town.names.length - 1]!, dawn = frames[0]!.year;
  const scenes = chain.filter((c) => c.kind in MAKERS), deep = scenes.filter((c) => c.year < -1e6), late = scenes.filter((c) => c.year >= -1e6);
  // A collision and the mountains it raised are one moment.
  const moments = [...new Set(deep.map((c) => c.year))].map((year) => deep.filter((c) => c.year === year));
  const lost = history.settlements.filter((t) => t.ended !== null && t.ended - t.founded > 300).sort((a, b) => peak(b) - peak(a))[0];
  const ruin = lost && chronicle.all.find((c) => c.kind === "ruin" && c.cell === lost.cell && Math.abs(c.year - lost.ended!) <= YEARS_PER_TURN);
  const makers = [...new Set(scenes.map((c) => MAKERS[c.kind]!))], realm = widest(atlas, town), alive = history.settlements.filter((t) => peopleIn(t, LAST_YEAR) > 0);

  return [
    { title: "Before anything had a name", text: `This is the story of one city, told from the beginning. ${chain[0]!.text}`, at: atlas.landward(), distance: 2.6e6, pitch: DOWN, year: dawn },
    ...moments.map((m, i): Stop => ({
      title: m[0]!.title, text: m.map((c) => c.text).join(" "), at: atlas.position(m[0]!.cell), distance: ORBIT, pitch: DOWN, year: moments[i - 1]?.[0]!.year ?? dawn, until: m[0]!.year,
    })),
    { title: "The land takes its shape", text: "The continents went on drifting until the map looked like this. Rain and ice did the rest.", at: site, distance: 2.2e6, pitch: DOWN, year: moments[moments.length - 1]?.[0]!.year ?? dawn, until: FIRST_YEAR },
    ...late.map((c): Stop => ({ title: c.title, text: c.text, at: site, distance: 60_000, pitch: -0.6, year: FIRST_YEAR })),
    { title: chronicle.all[town.cause]!.title, text: chronicle.all[town.cause]!.text, at: site, distance: 900, pitch: -0.42, year: town.founded, until: Math.min(LAST_YEAR, town.founded + 200) },
    {
      title: first.text === last.text ? `${last.text} grows` : `${first.text} becomes ${last.text}`,
      text: `${count(-town.founded)} years pass, and ${count(peopleIn(town, LAST_YEAR))} people come to live here. ${first.text === last.text ? "The name has not changed." : `Each generation says the name a little differently from the last. ${last.gloss === first.gloss ? `It still means “${last.gloss}”.` : `It meant “${first.gloss}”; now it means “${last.gloss}”.`}`}`,
      at: site, distance: 3200, pitch: -0.5, year: town.founded, until: LAST_YEAR,
    },
    ...(realm ? [{
      title: `${history.polities[realm.id]!.name} at its widest`, text: `${realm.year === LAST_YEAR ? "Today one realm rules" : `${count(-realm.year)} years ago one realm ruled`} ${count(realm.towns.length)} towns, and ${atlas.name(town, realm.year)} ${realm.year === LAST_YEAR ? "is" : "was"} among them.`,
      at: centre(realm.towns), distance: 1.3e6, pitch: DOWN, year: Math.max(FIRST_YEAR, history.polities[realm.id]!.founded), until: realm.year, layer: "realms",
    } satisfies Stop] : []),
    ...(lost && ruin ? [{
      title: ruin.title, text: `${atlas.name(lost, lost.ended!)} once held ${count(peak(lost))} people. ${ruin.text}`, at: lost.site, distance: 1500, pitch: -0.45, year: lost.ended! - 60, until: LAST_YEAR,
    } satisfies Stop] : []),
    { title: `${last.text}, tonight`, text: `The lamps are lit in streets that ${makers.join(", ")} and the first settlers made possible.`, at: site, distance: 420, pitch: -0.24, year: LAST_YEAR, hours: [17.2, 20.4] },
    { title: "Everything here has a reason", text: `${count(alive.length)} towns are lit tonight, and ${count(chronicle.all.length)} causes lie beneath them. Click any place, then read down its “Why?” until you reach the birth of the planet.`, at: site, distance: 2.1e6, pitch: DOWN, year: LAST_YEAR, hours: [21.5, 21.5] },
  ];
}

/** Offers the tour, then plays it: each stop flies somewhere, runs the clock, and waits long enough to be read. */
export function tour(atlas: Atlas, store: Store, view: View, canvas: HTMLElement): HTMLElement {
  const card = h("section.tour");
  let stops: Stop[] = [], at = -1, auto = true, arrived = false, clock = 0, heading = 0, told = store.state;

  /** Sets the scene, and remembers it, so that a change by anyone else can be told apart. */
  const tell = (change: Partial<State>) => { store.set(change); told = store.state; };
  const leave = () => {
    const { year, layer } = store.state;
    if (at >= 0) store.set({ year: year < FIRST_YEAR ? LAST_YEAR : year, layer: layer === "none" ? "realms" : layer });
    at = -1;
    card.classList.remove("open");
  };
  const finish = () => { leave(); store.set({ hour: 10, layer: "realms", year: LAST_YEAR }); };
  const show = (k: number) => {
    const stop = stops[k];
    if (!stop) return finish();
    at = k; arrived = false; clock = 0; heading = stop.pitch === DOWN ? 0 : 0.6 + k;
    tell({ playing: false, selected: null, year: stop.year, layer: stop.layer ?? "none", hour: stop.hours?.[0] ?? 10 });
    card.classList.add("open");
    card.replaceChildren(
      h("p.when", {}, `${k + 1} of ${stops.length}`), h("h2", {}, stop.title), h("p", {}, stop.text),
      h("div.steps", {}, h("button", { onclick: leave }, "Leave the tour"), k > 0 && h("button", { onclick: () => show(k - 1) }, "Back"), h("button.go", { onclick: () => show(k + 1) }, k + 1 < stops.length ? "Next" : "Explore")));
    void view.approach(stop.at, stop.distance, heading, stop.pitch).then(() => { if (at === k) arrived = true; });
  };
  const begin = () => { stops = composeTour(atlas); auto = true; show(0); };
  const offer = () => {
    card.classList.add("open");
    card.replaceChildren(h("h2", {}, "A world with reasons"), h("p", {}, "Every town, war and word here was caused by something before it. Follow one city from the first crust to tonight, or go anywhere you like."),
      h("div.steps", {}, h("button", { onclick: leave }, "Explore"), h("button.go", { onclick: begin }, "Take the tour")));
  };

  // Whoever takes the controls keeps them; the tour goes on only when asked.
  const yielded = () => { auto = false; if (at < 0) leave(); };
  document.addEventListener("pointerdown", (e) => { if (!card.contains(e.target as Node)) yielded(); }, true);
  canvas.addEventListener("wheel", yielded, { passive: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") leave(); if (STEERING.test(e.code) && !(e.target instanceof HTMLInputElement)) yielded(); });

  view.onFrame((dt) => {
    const stop = stops[at];
    if (!stop || !arrived) return;
    clock += dt;
    const share = Math.min(1, clock / SWEEP_SECONDS), { year, hour } = store.state;
    if (year !== told.year || hour !== told.hour) { auto = false; return; }
    if (stop.until !== undefined) {
      const raw = stop.year + (stop.until - stop.year) * share, now = raw < FIRST_YEAR ? raw : Math.floor(raw / YEARS_PER_TURN) * YEARS_PER_TURN;
      if (now !== year) tell({ year: now });
    }
    if (stop.hours) { const now = stop.hours[0] + (stop.hours[1] - stop.hours[0]) * share; if (now !== hour) tell({ hour: now }); }
    if (!auto) return;
    if (stop.pitch !== DOWN) view.hover(stop.at, stop.distance, (heading += TURN_RATE * dt), stop.pitch);
    if (clock > Math.max(stop.until === undefined ? 0 : SWEEP_SECONDS + 2, 4 + stop.text.length / 16) && at + 1 < stops.length) show(at + 1);
  });
  offer();
  return h("div", {}, card, h("button.replay", { onclick: begin }, "Take the tour"));
}
