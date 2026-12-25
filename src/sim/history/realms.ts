import { type Realm, type Sim, type Town } from "./state";
import { abandon } from "./towns";

const pair = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
const alive = (r: Realm) => r.ended === null;

export function measureRealms(sim: Sim): void {
  for (const r of sim.realms) r.size = [...r.towns].reduce((s, id) => s + sim.towns[id]!.pop, 0);
}

export function crownCities(sim: Sim, t: Town): void {
  if (t.realm >= 0 || t.pop < 1500 || !sim.rng.chance(0.03)) return;
  foundRealm(sim, t, [t], "Its granaries needed guards, the guards needed a captain, and the captain became a king.", [t.cause, sim.recentTrouble(t)]);
}

function foundRealm(sim: Sim, capital: Town, towns: Town[], text: string, why: number[]): Realm {
  const tongue = sim.tongueOf(capital), id = sim.realms.length, name = sim.tongues.polityName(tongue, capital.names[capital.names.length - 1]!, sim.rng, sim.year);
  const cause = sim.record("polity", capital.cell, `${name} rises`, text, why);
  const realm: Realm = {
    id, name, founded: sim.year, ended: null, capital: capital.id, people: capital.people_, hue: (id * 137.508 + 20) % 360, cause,
    towns: new Set(), faith: capital.faith_, size: 0, ruler: { name: "", skill: 0, until: 0, cause },
  };
  sim.realms.push(realm);
  for (const t of towns) transfer(sim, t, id);
  measureRealms(sim);
  crown(sim, realm);
  return realm;
}

function crown(sim: Sim, r: Realm): void {
  const skill = sim.rng.normal(), name = sim.tongues.personName(sim.peoples[r.people]!.tongue, sim.rng);
  const manner = skill > 1.1 ? "Songs were still sung about this reign centuries later." : skill < -1.1 ? "The court feasted while the border forts fell down." : "The reign was remembered as neither good nor bad.";
  const cause = sim.record("ruler", sim.towns[r.capital]!.cell, `${name} takes the throne of ${r.name}`, manner, [r.cause, r.ruler.cause]);
  r.ruler = { name, skill, until: sim.year + 10 * Math.max(1, Math.round(sim.rng.normal(2.4, 1))), cause };
}

export function transfer(sim: Sim, t: Town, to: number): void {
  sim.realms[t.realm]?.towns.delete(t.id);
  t.realm = to; t.since = sim.year;
  sim.realms[to]?.towns.add(t.id);
}

const strength = (sim: Sim, r: Realm) => {
  const seat = sim.towns[r.capital]!, arms = (sim.has(seat, "bronze") ? 1.35 : 1) * (sim.has(seat, "iron") ? 1.5 : 1) * (sim.has(seat, "riding") ? 1.3 : 1);
  return r.size ** 0.9 * arms * Math.exp(0.22 * r.ruler.skill);
};

export function rule(sim: Sim, r: Realm): void {
  if (!alive(r)) return;
  if (r.towns.size === 0) return dissolve(sim, r);
  if (!r.towns.has(r.capital)) r.capital = [...r.towns].reduce((a, b) => (sim.towns[b]!.pop > sim.towns[a]!.pop ? b : a));
  if (r.ruler.until <= sim.year) crown(sim, r);
  if (secede(sim, r)) {
    // A great empire rarely loses just one province: the first revolt shows the others it can be done.
    for (let i = 0; i < r.towns.size / 90; i++) if (sim.rng.chance(0.7)) secede(sim, r, true);
    return;
  }
  const border = frontier(sim, r);
  for (let i = 0; i <= r.towns.size / 12; i++) expand(sim, r, border);
  build(sim, r);
}

function dissolve(sim: Sim, r: Realm): void {
  r.ended = sim.year;
  sim.wars = sim.wars.filter((w) => w.by !== r.id && w.on !== r.id);
}

/** Far provinces with a different tongue, a weak ruler or fresh hardship are the first to go. */
function secede(sim: Sim, r: Realm, forced = false): boolean {
  if (r.towns.size < 5) return false;
  const seat = sim.towns[r.capital]!, towns = [...r.towns].map((id) => sim.towns[id]!), { grid } = sim.planet;
  const troubled = towns.filter((t) => sim.recentTrouble(t) >= 0).length / towns.length;
  const strain = 0.001 + 0.012 * (towns.length / 160) ** 1.4 + troubled * 0.025 - r.ruler.skill * 0.006;
  if (!forced && !sim.rng.chance(Math.max(0.001, strain))) return false;
  const rival = towns.filter((t) => t !== seat).reduce((a, b) => (score(b) > score(a) ? b : a));
  function score(t: Town) { return Math.sqrt(t.pop) * (0.1 + grid.angle(t.cell, seat.cell)) * (t.people_ === r.people ? 1 : 1.8); }
  const leaving = towns.filter((t) => t !== seat && grid.angle(t.cell, rival.cell) < grid.angle(t.cell, seat.cell) * 0.9);
  const foreign = rival.people_ !== r.people, trouble = sim.recentTrouble(rival);
  const reason = trouble >= 0 ? `Their troubles had begun with "${sim.cause(trouble).title}", and no help came from the capital.`
    : foreign ? "They spoke another language from their rulers and had never forgotten it." : `${sim.name(seat)} was far away and its ruler weak.`;
  const child = foundRealm(sim, rival, leaving, `${sim.name(rival)} and its neighbours broke away from ${r.name}. ${reason}`, [trouble >= 0 ? trouble : r.ruler.cause, r.cause, rival.cause]);
  sim.truces.set(pair(r.id, child.id), sim.year + 40);
  return true;
}

/** Towns of other realms, or of none, that can be reached directly from this one. */
function frontier(sim: Sim, r: Realm): Town[] {
  const border: Town[] = [];
  for (const id of r.towns) for (const l of sim.towns[id]!.links) {
    const t = sim.towns[l.to]!;
    if (t.realm !== r.id && (!l.sea || l.route >= 0)) border.push(t);
  }
  return border;
}

/** How naturally a town fits a realm: surrounded by its towns, and within reach of its capital. */
function hold(sim: Sim, r: Realm, t: Town): number {
  const inside = t.links.filter((l) => sim.towns[l.to]!.realm === r.id).length / Math.max(1, t.links.length);
  return (0.05 + inside ** 2) * Math.exp(-sim.planet.grid.angle(t.cell, sim.towns[r.capital]!.cell) / 0.3);
}

function expand(sim: Sim, r: Realm, border: Town[]): void {
  const options = border.filter((t) => t.realm !== r.id);
  if (options.length === 0 || !sim.rng.chance(0.6 + 0.1 * r.ruler.skill)) return;
  const target = sim.rng.weighted(options, (t) => Math.sqrt(t.pop) * (sim.land.ore.has(t.cell) ? 3 : 1) * hold(sim, r, t)), owner = target.realm >= 0 ? sim.realms[target.realm]! : null;
  if (!owner) {
    if (strength(sim, r) < target.pop * 1.4) return;
    const cause = sim.record("polity", target.cell, `${sim.name(target)} submits to ${r.name}`, "Tribute was cheaper than a siege.", [r.ruler.cause, target.cause]);
    transfer(sim, target, r.id);
    sim.vex(target, cause, 30);
    return;
  }
  const atWar = sim.wars.some((w) => pair(w.by, w.on) === pair(r.id, owner.id)), truce = (sim.truces.get(pair(r.id, owner.id)) ?? -1e9) > sim.year;
  const ambition = 0.09 * Math.exp(0.4 * r.ruler.skill) * (r.faith >= 0 && owner.faith >= 0 && r.faith !== owner.faith ? 1.7 : 1);
  if (atWar || truce || strength(sim, r) < strength(sim, owner) * 1.1 || !sim.rng.chance(ambition)) return;
  const seat = sim.towns[r.capital]!, hunger = sim.recentTrouble(seat), prize = sim.land.ore.get(target.cell);
  const [motive, principal] = hunger >= 0 ? [`"${sim.cause(hunger).title}" had left ${r.name} desperate, and ${owner.name} still had grain.`, hunger]
    : prize ? [`${r.ruler.name} wanted the ${prize} of ${sim.name(target)}.`, sim.land.causeOf(target.cell, prize)]
    : r.faith !== owner.faith && r.faith >= 0 ? [`The priests of ${sim.faiths[r.faith]!.name} called the people of ${owner.name} unbelievers.`, sim.faiths[r.faith]!.cause]
    : [`${r.ruler.name} claimed ${sim.name(target)} by an old and doubtful right.`, r.ruler.cause];
  const cause = sim.record("war", target.cell, `${r.name} marches on ${owner.name}`, motive, [principal, r.cause, owner.cause]);
  sim.wars.push({ by: r.id, on: owner.id, since: sim.year, until: sim.year + 10 * (1 + sim.rng.int(5)), cause, score: 0 });
}

export function fight(sim: Sim): void {
  for (const war of [...sim.wars]) {
    const by = sim.realms[war.by]!, on = sim.realms[war.on]!;
    if (!alive(by) || !alive(on) || war.until < sim.year) {
      sim.wars = sim.wars.filter((w) => w !== war);
      sim.truces.set(pair(war.by, war.on), sim.year + 30 + 10 * sim.rng.int(6));
      continue;
    }
    const a = strength(sim, by), b = strength(sim, on), rounds = 1 + sim.rng.int(1 + Math.ceil(on.towns.size / 6));
    for (let i = 0; i < rounds; i++) {
      const wins = sim.rng.chance(a ** 1.6 / (a ** 1.6 + b ** 1.6)), [victor, loser] = wins ? [by, on] : [on, by];
      const front = [...loser.towns].map((id) => sim.towns[id]!).filter((t) => t.links.some((l) => sim.towns[l.to]!.realm === victor.id));
      if (front.length > 0) seize(sim, sim.rng.weighted(front, (t) => hold(sim, victor, t)), victor, loser, war.cause);
    }
  }
}

function seize(sim: Sim, t: Town, victor: Realm, loser: Realm, war: number): void {
  const walled = t.walls.length > 0 && t.walls[t.walls.length - 1]! > sim.year - 400;
  if (walled && sim.rng.chance(0.4)) { t.pop *= 0.93; return; }
  const sacked = sim.rng.chance(walled ? 0.45 : 0.2), capital = loser.capital === t.id;
  t.pop *= sacked ? sim.rng.range(0.45, 0.75) : 0.92;
  const notable = sacked || capital || t.pop > 4000;
  const cause = !notable ? war : sim.record("war", t.cell, `${sim.name(t)} ${sacked ? "is burned" : "falls"}`,
    sacked ? `Soldiers of ${victor.name} broke in at dawn and fires burned for three days.` : `${sim.name(t)} opened its gates to ${victor.name}${capital ? `, and ${loser.name} lost its capital` : ""}.`, [war, t.cause]);
  if (sacked) t.burned.push(sim.year);
  transfer(sim, t, victor.id);
  sim.vex(t, cause, 60);
  if (sacked && t.pop > 900 && sim.rng.chance(0.07)) abandon(sim, t, {
    title: `${sim.name(t)} is wiped from the map`, text: `${victor.name} pulled down what the fire had left, sold the living and forbade anyone to build there again.`, cause,
  });
}

function build(sim: Sim, r: Realm): void {
  const seat = sim.towns[r.capital]!, threat = sim.wars.find((w) => w.on === r.id);
  for (const id of r.towns) {
    const t = sim.towns[id]!, last = t.walls[t.walls.length - 1] ?? -1e9;
    if (t.pop > 1800 && last < sim.year - 350 && sim.rng.chance(threat ? 0.2 : 0.012)) t.walls.push(sim.year);
  }
  if (seat.pop < 7000 || seat.monuments.length > 7 || !sim.rng.chance(0.02 + 0.008 * r.ruler.skill)) return;
  const kinds = ["temple", "palace", "tomb", ...(seat.coastal ? ["lighthouse"] as const : []), ...(sim.has(seat, "writing") ? ["academy"] as const : [])] as const;
  const kind = sim.rng.pick(kinds), god = sim.faiths[seat.faith_]?.name ?? sim.tongues.godName(sim.tongueOf(seat), sim.rng);
  const name = kind === "temple" ? `Temple of ${god}` : kind === "lighthouse" ? `Light of ${sim.name(seat)}` : `${kind[0]!.toUpperCase()}${kind.slice(1)} of ${r.ruler.name}`;
  const cause = sim.record("monument", seat.cell, `The ${name} is finished`, `${r.ruler.name} meant it to outlast ${r.name}.`, [r.ruler.cause, seat.cause]);
  seat.monuments.push({ year: sim.year, kind, name, cause });
}
