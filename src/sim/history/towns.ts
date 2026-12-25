import type { Concept, NameStage } from "../people";
import { neighbours } from "../tectonics";
import { FEATURE_REASON, FEATURE_WORDS, type Feature } from "./sites";
import { blankTurns, TECHS, type Link, type Sim, type Tech, type Town } from "./state";

const FLAVOUR: readonly Concept[] = ["new", "great", "old", "red", "white", "black", "holy", "wolf", "bull", "stone", "tree", "high", "low", "king", "star",
  "winter", "storm", "eagle", "horse", "serpent", "fire", "moon", "small", "north", "south", "east", "west", "green", "god", "iron", "salt"];
/** Most people farm; only this share of those the land feeds live in the town itself. */
const TOWN_SHARE = 0.14;
const YIELD: Partial<Record<Tech, number>> = { irrigation: 1.45, bronze: 1.1, iron: 1.3, plough: 1.5, coinage: 1.1, printing: 1.15 };

/** Starts a town at a cell. `parent` is the town its settlers left, if any. */
export function found(sim: Sim, cell: number, people: number, parent: Town | null, why: number[]): Town {
  const { grid, water } = sim.planet, feature: Feature = sim.land.sites[cell]?.feature ?? "soil";
  const tongue = sim.peoples[people]!.tongue, words = FEATURE_WORDS[feature];
  const name = sim.coin(tongue, () => (sim.rng.chance(0.88) ? [sim.rng.pick(words), sim.rng.pick(FLAVOUR)] : [sim.rng.pick(words)])), place = sim.land.causeOf(cell, feature);
  const origin = parent ? `Settlers from ${sim.name(parent)} stopped` : `The first farmers of the ${sim.peoples[people]!.name} stayed`;
  const trouble = parent ? sim.recentTrouble(parent) : -1;
  const cause = sim.record("settlement", cell, `${name.text} is founded`,
    `${origin} ${FEATURE_REASON[feature]}. They called it ${name.text}, "${name.gloss}".`, [place, trouble, parent?.cause, ...why]);
  const town: Town = {
    id: sim.towns.length, cell, site: siteOf(sim, cell), founded: sim.year, ended: null, cause, feature,
    names: [{ year: sim.year, text: name.text, gloss: name.gloss, tongue, cause, form: name.form }],
    river: water.riverAt[cell]!, coastal: sim.land.coastal[cell] === 1, ...blankTurns(), walls: [], burned: [], monuments: [],
    people_: people, faith_: parent?.faith_ ?? -1, realm: parent?.realm ?? -1, since: sim.year, pop: parent ? Math.min(260, parent.pop * 0.12) : 220,
    fields: [], links: [], knows: parent ? Int32Array.from(parent.knows) : new Int32Array(TECHS.length).fill(-1), trouble: null, restless: -Infinity,
  };
  sim.towns.push(town);
  sim.townAt.set(cell, town.id);
  let ring = [cell];
  sim.claimed[cell] = town.id;
  town.fields.push(cell);
  for (let d = 0; d < 2; d++) {
    ring = ring.flatMap((c) => Array.from(neighbours(grid, c))).filter((m) => {
      if (sim.claimed[m]! >= 0 || sim.planet.terrain.elevation[m]! <= 0) return false;
      sim.claimed[m] = town.id;
      town.fields.push(m);
      return true;
    });
  }
  if (town.realm >= 0) sim.realms[town.realm]!.towns.add(town.id);
  connect(sim, town);
  nameRiver(sim, town);
  nameRange(sim, town);
  return town;
}

function siteOf(sim: Sim, cell: number): [number, number, number] {
  const p = sim.planet.grid.pos, [x, y, z] = sim.rng.unitVector(), nudge = 0.0005;
  const v = [p[cell * 3]! + x * nudge, p[cell * 3 + 1]! + y * nudge, p[cell * 3 + 2]! + z * nudge], l = Math.hypot(...v);
  return [v[0]! / l, v[1]! / l, v[2]! / l];
}

function connect(sim: Sim, town: Town): void {
  const reached = sim.explore(town.cell, 14, 22), found: { id: number; cost: number }[] = [];
  for (const cell of reached.cells) {
    const id = sim.townAt.get(cell);
    if (id !== undefined && id !== town.id) found.push({ id, cost: reached.cost[cell]! });
  }
  for (const { id, cost } of found.sort((a, b) => a.cost - b.cost || a.id - b.id).slice(0, 3)) {
    const path: number[] = [], other = sim.towns[id]!;
    for (let c = other.cell; c >= 0; c = reached.prev[c]!) path.push(c);
    const link: Omit<Link, "to"> = { cost, path: path.reverse(), sea: path.some((c) => sim.planet.terrain.elevation[c]! <= 0), route: -1 };
    town.links.push({ ...link, to: id });
    other.links.push({ ...link, to: town.id });
  }
}

function nameRiver(sim: Sim, town: Town): void {
  if (town.river < 0 || sim.riverNames.has(town.river)) return;
  const tongue = sim.tongueOf(town), name = sim.coin(tongue, () => ["river", sim.rng.pick(FLAVOUR)]);
  const stage: NameStage = { year: sim.year, text: name.text, gloss: name.gloss, tongue, cause: town.cause, form: name.form };
  sim.riverNames.set(town.river, [stage]);
}

function nameRange(sim: Sim, town: Town): void {
  const range = sim.planet.terrain.cause[town.cell]!;
  if (sim.cause(range).kind !== "range" || sim.land.steep[town.cell]! < 150 || sim.rangeNames.has(range)) return;
  const tongue = sim.tongueOf(town), name = sim.coin(tongue, () => ["mountain", sim.rng.pick(FLAVOUR)]);
  sim.rangeNames.set(range, [{ year: sim.year, text: name.text, gloss: name.gloss, tongue, cause: town.cause, form: name.form }]);
}

/** A smaller town could not spare enough settlers for a colony to live. */
const COLONIST = 500;

/** How many people a town's fields, trade and rank can feed this turn. */
export function capacity(sim: Sim, t: Town): number {
  const skill = TECHS.reduce((m, tech) => m * (sim.has(t, tech) ? YIELD[tech] ?? 1 : 1), 1);
  const food = t.fields.reduce((s, c) => s + sim.land.capacity[c]! * sim.weather[c]!, 0) * skill;
  // A town grows on what passes through it, so good sites next to big towns become bigger still.
  const pull = 0.3 + 1.5 * (sim.land.sites[t.cell]?.worth ?? 0.2);
  const trade = t.links.reduce((s, l) => s + (l.route >= 0 ? sim.towns[l.to]!.pop ** 0.74 * (l.sea ? 1.5 : 1) : 0), 0) * pull;
  const realm = t.realm >= 0 ? sim.realms[t.realm]! : null;
  const court = realm?.capital === t.id ? 0.09 * realm.size : 0;
  return 70 + food * TOWN_SHARE + trade * (sim.has(t, "coinage") ? 1.12 : 1) + court;
}

export function grow(sim: Sim, t: Town): void {
  const room = capacity(sim, t), crowding = t.pop / room;
  t.pop += t.pop * (crowding < 1 ? 0.16 * (1 - crowding) : -Math.min(0.35, 0.5 * (crowding - 1)));
  if (t.pop < 45) return abandon(sim, t);
  if (t.pop < COLONIST || crowding < 0.72 || t.restless > sim.year || !sim.rng.chance(0.13)) return;
  if (!colonise(sim, t)) t.restless = sim.year + 600;
}

function colonise(sim: Sim, t: Town): boolean {
  const voyage = sim.has(t, "compass") && sim.rng.chance(0.1), boats = voyage ? 70 : sim.has(t, "sailing") ? 24 : 3;
  let best = -1, bestScore = 0.2;
  const reached = sim.explore(t.cell, voyage ? 36 : 13, boats);
  for (const cell of reached.cells) {
    const site = sim.land.sites[cell], cost = reached.cost[cell]!;
    if (!site || sim.claimed[cell]! >= 0 || cost < 2.5) continue;
    const score = site.worth * sim.rng.range(0.7, 1.3) + sim.land.capacity[cell]! / 1200 - cost * 0.03;
    if (score > bestScore) { best = cell; bestScore = score; }
  }
  if (best < 0) return false;
  const colony = found(sim, best, t.people_, t, []);
  t.pop -= colony.pop;
  return true;
}

/** Empties a town. With a `doom`, the end came at once and no one dares to build there again. */
export function abandon(sim: Sim, t: Town, doom?: { title: string; text: string; cause: number }): void {
  if (doom) sim.land.sites[t.cell] = undefined;
  t.ended = sim.year;
  for (const c of t.fields) if (sim.claimed[c] === t.id) sim.claimed[c] = -1;
  sim.townAt.delete(t.cell);
  sim.realms[t.realm]?.towns.delete(t.id);
  for (const l of t.links) {
    if (l.route >= 0) sim.routes[l.route]!.closed ??= sim.year;
    const other = sim.towns[l.to]!;
    other.links = other.links.filter((k) => k.to !== t.id);
  }
  t.links = [];
  sim.record("ruin", t.cell, doom?.title ?? `${sim.name(t)} is abandoned`,
    doom?.text ?? "The last families left with what they could carry. Wind and roots began taking the walls apart.", [doom?.cause ?? sim.recentTrouble(t), t.cause]);
}

/** Paths harden into roads and sea lanes once the towns at both ends are worth visiting. */
export function openRoutes(sim: Sim, t: Town): void {
  for (const link of t.links) {
    const other = sim.towns[link.to]!;
    if (link.route >= 0 || link.to < t.id || t.pop < 400 || other.pop < 400) continue;
    if (link.sea && !(sim.has(t, "sailing") || sim.has(other, "sailing"))) continue;
    const kind = link.sea ? "sea" : "road", a = sim.name(t), b = sim.name(other);
    const cause = sim.record("route", t.cell, link.sea ? `Ships begin to sail between ${a} and ${b}` : `A road joins ${a} and ${b}`,
      link.sea ? "What one harbour lacked the other could sell, and the crossing became routine."
        : "Feet, hooves and wheels wore the easiest line through the country until it became a road.",
      [t.cause, other.cause, link.sea ? Math.max(sim.learnt(t, "sailing"), sim.learnt(other, "sailing")) : -1]);
    const route = sim.routes.push({ a: t.id, b: other.id, cells: link.path, kind, opened: sim.year, closed: null, cause }) - 1;
    link.route = route;
    other.links.find((l) => l.to === t.id)!.route = route;
  }
}

const NEEDS: Record<Tech, { after: number; size: number; when: (sim: Sim, t: Town) => number | false; title: string; text: string }> = {
  irrigation: { after: -5400, size: 500, when: (s, t) => t.river >= 0 && s.planet.water.rivers[t.river]!.cause, title: "Water led to the fields", text: "Farmers cut channels from the river and stopped waiting for rain." },
  sailing: { after: -4600, size: 500, when: (_, t) => t.coastal && t.cause, title: "The first sails", text: "Someone hung woven cloth from a mast and let the wind do the rowing." },
  bronze: { after: -3600, size: 900, when: (s, t) => ore(s, t, "copper"), title: "Bronze", text: "Smiths found that copper melted with a little tin made an edge that held." },
  writing: { after: -3400, size: 3000, when: (_, t) => t.cause, title: "Marks that speak", text: "Clerks counting grain pressed signs into clay, and the signs began to hold words." },
  riding: { after: -3000, size: 700, when: (s, t) => ["steppe", "savanna"].includes(biomeOf(s, t)) && t.cause, title: "Riders", text: "Herders on the open grass learned to stay on a horse's back at full gallop." },
  iron: { after: -1500, size: 1200, when: (s, t) => s.has(t, "bronze") && ore(s, t, "iron"), title: "Iron", text: "A hotter furnace turned common red earth into metal harder than bronze, and cheap enough for farmers." },
  coinage: { after: -1100, size: 5000, when: (s, t) => s.has(t, "writing") && t.cause, title: "Coined money", text: "Lumps of metal stamped with a ruler's seal no longer needed weighing." },
  plough: { after: -700, size: 2500, when: (s, t) => s.has(t, "iron") && s.learnt(t, "iron"), title: "The heavy plough", text: "An iron share turned the wet, heavy soils that wooden ploughs only scratched." },
  compass: { after: -650, size: 8000, when: (s, t) => t.coastal && s.has(t, "sailing") && s.learnt(t, "sailing"), title: "The needle that finds north", text: "Sailors stopped hugging the coast and struck out across open ocean." },
  printing: { after: -420, size: 15000, when: (s, t) => s.has(t, "writing") && s.learnt(t, "writing"), title: "Printed books", text: "Movable type made in a day what a scribe copied in a year." },
};

const biomeOf = (sim: Sim, t: Town) => {
  const { climate } = sim.planet;
  return ["ocean", "ice", "tundra", "boreal", "temperate", "temperate rainforest", "steppe", "mediterranean", "desert", "cold desert", "savanna", "monsoon forest", "rainforest", "alpine"][climate.biome[t.cell]!]!;
};

function ore(sim: Sim, t: Town, kind: "copper" | "iron"): number | false {
  const near = [t, ...t.links.map((l) => sim.towns[l.to]!)];
  for (const town of near) for (const c of town.fields) if (sim.land.ore.get(c) === kind) return sim.land.causeOf(c, kind);
  return false;
}

export function learn(sim: Sim, t: Town): void {
  TECHS.forEach((tech, i) => {
    if (t.knows[i]! >= 0) return;
    const teacher = t.links.find((l) => l.route >= 0 && sim.towns[l.to]!.knows[i]! >= 0);
    if (teacher && sim.rng.chance(0.14)) { t.knows[i] = sim.towns[teacher.to]!.knows[i]!; return; }
    const need = NEEDS[tech];
    if (sim.year < need.after || t.pop < need.size || !sim.rng.chance(0.0007 * Math.log10(t.pop))) return;
    const because = need.when(sim, t);
    if (because === false) return;
    t.knows[i] = sim.record("invention", t.cell, `${need.title}, at ${sim.name(t)}`, need.text, [because, t.cause]);
  });
}
