import { BIOMES } from "../climate";
import type { Sim, Town } from "./state";
import { abandon } from "./towns";

const DRY = new Set(["desert", "cold desert", "steppe", "savanna", "mediterranean"]);
/** How near a great eruption buries a town, in radians. */
const BURIAL = 0.07;
/** While towns are this rare, fate spares them. */
const FEW = 40;

interface Spell { centre: number; radius: number; until: number; harshness: number }

/** Things no one chose: droughts, eruptions, plagues, new faiths, and the slow drift of peoples and tongues. */
export class Fate {
  private spells: Spell[] = [];
  private overcast = false;
  private plague: { cause: number; deadliness: number; front: Set<number>; hit: Set<number> } | null = null;

  constructor(private readonly sim: Sim) {}

  turn(before: Town[]): void {
    this.weather(before);
    const living = before.filter((t) => t.ended === null);
    this.sickness(living);
    this.believe(living);
    this.assimilate(living);
    this.splitPeoples(living);
  }

  private weather(living: Town[]): void {
    const { sim } = this, { grid, tectonics, chronicle, terrain, climate } = sim.planet;
    this.spells = this.spells.filter((s) => s.until > sim.year);
    if (sim.rng.chance(0.11)) {
      const town = sim.rng.pick(living);
      const cause = sim.record("drought", town.cell, "The rains fail", "The wet winds shifted a few degrees and stayed there. Wells went dry one after another.",
        [sim.land.causeOf(town.cell, "soil")]);
      const spell = { centre: town.cell, radius: sim.rng.range(0.12, 0.38), until: sim.year + 10 * (2 + sim.rng.int(4)), harshness: sim.rng.range(0.3, 0.65) };
      this.strike(spell, cause, living);
      const parched = living.filter((t) => t.pop > 900 && grid.angle(t.cell, town.cell) < spell.radius && DRY.has(BIOMES[climate.biome[t.cell]!]!));
      if (parched.length > 0 && living.length > FEW && sim.rng.chance(0.4)) {
        const lost = sim.rng.pick(parched);
        abandon(sim, lost, { title: `The last well in ${sim.name(lost)} runs dry`, text: "The city emptied in a single season. Sand came in through the gates and nobody was left to sweep it out.", cause });
      }
    }
    if (sim.rng.chance(0.014)) {
      const spot = sim.rng.pick(tectonics.hotspots), [x, y, z] = [0, 1, 2].map((k) => tectonics.grid.pos[spot.cell * 3 + k]!) as [number, number, number];
      const cell = grid.nearest(x, y, z), under = terrain.elevation[cell]! <= 0 ? " Out at sea, an island that had stood for ages was gone by evening." : "";
      const cause = chronicle.record({
        kind: "eruption", year: sim.year, cell, because: [spot.cause], title: "The mountain that hid the sun",
        text: `A volcano over an ancient plume blew itself apart. Ash dimmed the sun across half the world and summers failed.${under}`,
      });
      this.strike({ centre: cell, radius: 1.2, until: sim.year + 20, harshness: 0.4 }, cause, living);
      for (const t of living.length > FEW ? living : []) if (t.pop > 300 && t.ended === null && grid.angle(t.cell, cell) < BURIAL) {
        abandon(sim, t, { title: `Ash buries ${sim.name(t)}`, text: "It fell for two days and a night, deeper than the rooftops. Those who stayed to guard their houses are in them still.", cause });
      }
    }
    if (this.overcast) sim.weather.fill(1);
    this.overcast = this.spells.length > 0;
    for (const { centre, radius, harshness } of this.spells) {
      const [x, y, z] = grid.pos.subarray(centre * 3, centre * 3 + 3) as unknown as [number, number, number], edge = Math.cos(radius);
      for (let c = 0; c < grid.count; c++) if (grid.dot(c, x, y, z) > edge) sim.weather[c]! *= 1 - harshness;
    }
  }

  private strike(spell: Spell, cause: number, living: Town[]): void {
    const { sim } = this;
    this.spells.push(spell);
    const hit = living.filter((t) => sim.planet.grid.angle(t.cell, spell.centre) < spell.radius);
    for (const t of hit) sim.vex(t, cause, spell.until - sim.year + 40);
    for (const realm of new Set(hit.map((t) => t.realm))) {
      const worst = hit.filter((t) => t.realm === realm).reduce((a, b) => (b.pop > a.pop ? b : a));
      if (realm < 0 || worst.pop < 5000) continue;
      sim.vex(worst, sim.record("famine", worst.cell, `Hunger in ${sim.name(worst)}`, "Bread cost more than silver, then there was no bread to buy.", [cause, worst.cause]), 60);
    }
  }

  private sickness(living: Town[]): void {
    const { sim } = this, cities = living.filter((t) => t.pop > 4000 && t.links.filter((l) => l.route >= 0).length >= 2);
    if (!this.plague && cities.length > 0 && sim.rng.chance(0.022)) {
      const first = sim.rng.weighted(cities, (t) => t.pop), port = first.links.some((l) => l.sea && l.route >= 0);
      const route = first.links.find((l) => l.route >= 0 && l.sea === port)!;
      const cause = sim.record("plague", first.cell, `Plague breaks out in ${sim.name(first)}`,
        port ? "It came ashore with the rats, and left again on every ship." : "It came up the road with a caravan, and went on with the next one.",
        [sim.routes[route.route]!.cause, first.cause, sim.recentTrouble(first)]);
      this.plague = { cause, deadliness: sim.rng.range(0.14, 0.42), front: new Set([first.id]), hit: new Set() };
    }
    if (!this.plague) return;
    const { cause, deadliness, hit } = this.plague;
    let front = this.plague.front;
    for (let wave = 0; wave < 5; wave++) {
      const next = new Set<number>();
      for (const id of front) {
        const t = sim.towns[id]!;
        if (hit.has(id) || t.ended !== null) continue;
        hit.add(id);
        t.pop *= 1 - deadliness * sim.rng.range(0.5, 1.2);
        sim.vex(t, cause, 60);
        for (const l of t.links) if (l.route >= 0 && !hit.has(l.to) && sim.rng.chance(0.7)) next.add(l.to);
      }
      front = next;
    }
    this.plague = front.size > 0 ? { ...this.plague, front } : null;
  }

  private believe(living: Town[]): void {
    const { sim } = this;
    const latest = sim.faiths[sim.faiths.length - 1]?.year ?? -Infinity;
    if (sim.faiths.length < 9 && sim.year > -2800 && sim.year - latest > 180) {
      const prophetTown = sim.rng.pick(living), trouble = sim.recentTrouble(prophetTown);
      if (trouble >= 0 && prophetTown.pop > 600 && sim.rng.chance(0.2)) {
        const tongue = sim.tongueOf(prophetTown), god = sim.tongues.godName(tongue, sim.rng), prophet = sim.tongues.personName(tongue, sim.rng);
        const cause = sim.record("faith", prophetTown.cell, `${prophet} preaches in ${sim.name(prophetTown)}`,
          `The old gods had done nothing. ${prophet} spoke of ${god}, who asked for mercy instead of blood, and people listened.`, [trouble, prophetTown.cause]);
        const id = sim.faiths.push({ id: sim.faiths.length, name: god, year: sim.year, holySettlement: prophetTown.id, parent: prophetTown.faith_, cause }) - 1;
        prophetTown.faith_ = id;
      }
    }
    for (const t of living) {
      const state = t.realm >= 0 ? sim.realms[t.realm]!.faith : -1;
      if (state >= 0 && state !== t.faith_ && sim.rng.chance(0.05)) { t.faith_ = state; continue; }
      if (t.links.length === 0 || !sim.rng.chance(t.faith_ < 0 ? 0.12 : 0.012)) continue;
      const other = sim.towns[sim.rng.pick(t.links).to]!;
      if (other.faith_ >= 0) t.faith_ = other.faith_;
    }
    for (const r of sim.realms) {
      if (r.ended !== null) continue;
      const seat = sim.towns[r.capital]!;
      if (seat.faith_ !== r.faith && sim.rng.chance(0.1)) r.faith = seat.faith_;
    }
  }

  /** Long rule by another people changes what a town speaks, and then what it is called. */
  private assimilate(living: Town[]): void {
    const { sim } = this;
    for (const t of living) {
      const realm = t.realm >= 0 ? sim.realms[t.realm]! : null;
      if (!realm || realm.people === t.people_ || sim.year - t.since < 120 || !sim.rng.chance(0.035)) continue;
      t.people_ = realm.people;
      const tongue = sim.tongueOf(t), before = sim.name(t), last = t.names[t.names.length - 1]!;
      if (last.tongue === tongue) continue;
      const renamed = sim.rng.chance(0.18), fresh = renamed ? sim.coin(tongue, () => [sim.rng.pick(["town", "fort", "wall", "harbour"]), sim.rng.pick(["victory", "king", "new", "peace"])]) : { ...sim.tongues.adaptName(last.form, tongue, sim.year), gloss: last.gloss };
      if (fresh.text === before) { t.names[t.names.length - 1] = { ...last, tongue, form: fresh.form }; continue; }
      const cause = sim.record("word", t.cell, `${before} becomes ${fresh.text}`,
        renamed ? `Its rulers struck out the old name and wrote a new one: "${fresh.gloss}".` : `Grandchildren of the conquered spoke their rulers' language, and the old name bent to fit it.`,
        [realm.cause, last.cause]);
      t.names.push({ year: sim.year, text: fresh.text, gloss: fresh.gloss, tongue, cause, form: fresh.form });
    }
  }

  private splitPeoples(living: Town[]): void {
    const { sim } = this, { grid } = sim.planet;
    for (const people of [...sim.peoples]) {
      const age = sim.year - people.year;
      if (age < 900) continue;
      const towns = living.filter((t) => t.people_ === people.id);
      if (towns.length < 16 || !sim.rng.chance(0.02)) continue;
      const home = towns.reduce((a, b) => (b.pop > a.pop ? b : a));
      const far = towns.reduce((a, b) => (grid.angle(b.cell, home.cell) > grid.angle(a.cell, home.cell) ? b : a));
      const apart = towns.filter((t) => grid.angle(t.cell, far.cell) < grid.angle(t.cell, home.cell));
      const rest = towns.filter((t) => !apart.includes(t));
      for (const [group, seat] of [[apart, far], [rest, home]] as const) this.branch(people.id, group, seat);
    }
  }

  private branch(parent: number, towns: Town[], seat: Town): void {
    const { sim } = this, old = sim.peoples[parent]!, neighbour = seat.links.map((l) => sim.tongueOf(sim.towns[l.to]!)).find((x) => x !== old.tongue);
    const cause = sim.record("language", seat.cell, `The ${old.name} drift apart around ${sim.name(seat)}`,
      "Travellers between the two halves of the country first laughed at each other's accents, then needed interpreters.", [old.cause, seat.cause]);
    const tongue = sim.tongues.diverge(old.tongue, sim.year, cause, neighbour), id = sim.peoples.length;
    sim.peoples.push({ id, name: sim.tongues.peopleName(tongue.id, sim.rng), tongue: tongue.id, parent, year: sim.year, homeland: seat.id, faith: old.faith, cause });
    for (const t of towns) {
      t.people_ = id;
      const last = t.names[t.names.length - 1]!;
      const worn = last.tongue === old.tongue ? sim.tongues.evolveName(last.form, old.tongue, tongue.id, sim.year) : sim.tongues.adaptName(last.form, tongue.id, sim.year);
      if (worn.text !== last.text) t.names.push({ year: sim.year, text: worn.text, gloss: last.gloss, tongue: tongue.id, cause, form: worn.form });
    }
    for (const r of sim.realms) if (r.ended === null && r.people === parent && towns.some((t) => t.id === r.capital)) r.people = id;
  }
}
