import type { Rng } from "../../core/rng";
import { FIRST_YEAR, LAST_YEAR, YEARS_PER_TURN, type History } from "../people";
import type { Planet } from "../planet";
import { Fate } from "./fate";
import { crownCities, fight, measureRealms, rule } from "./realms";
import { surveyLand } from "./sites";
import { Sim, type Namer, type Realm, type Town } from "./state";
import { found, grow, learn, openRoutes } from "./towns";

export function simulateHistory(planet: Planet, tongues: Namer, rng: Rng, progress: (share: number) => void = () => {}): History {
  const sim = new Sim(planet, surveyLand(planet, rng.fork("land")), tongues, rng.fork("events")), fate = new Fate(sim);
  const cradles = chooseCradles(sim);
  for (; sim.year <= LAST_YEAR; sim.year += YEARS_PER_TURN) {
    for (const cradle of cradles) if (cradle.year === sim.year) settleCradle(sim, cradle.cell);
    const living = sim.living;
    if (living.length > 0) fate.turn(living);
    for (const t of sim.living) { grow(sim, t); }
    for (const t of sim.living) { openRoutes(sim, t); learn(sim, t); crownCities(sim, t); }
    measureRealms(sim);
    for (const r of [...sim.realms]) rule(sim, r);
    fight(sim);
    sim.snapshot();
    if (sim.turn % 20 === 0) progress((sim.year - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR));
  }
  return {
    settlements: sim.towns.map(settlementOf), polities: sim.realms.map(polityOf), peoples: sim.peoples, faiths: sim.faiths,
    tongues: [...tongues.list], routes: sim.routes, riverNames: sim.riverNames, rangeNames: sim.rangeNames,
  };
}

/** The handful of places rich enough for farming to begin on its own, far enough apart to do so independently. */
function chooseCradles(sim: Sim): { cell: number; year: number }[] {
  const { grid } = sim.planet, richness = sim.land.capacity.map((v, c) => {
    if (!sim.land.sites[c]) return 0;
    let sum = v;
    for (let k = 0; k < grid.degree[c]!; k++) sum += sim.land.capacity[grid.nbr[c * 6 + k]!]!;
    return sum;
  });
  const ranked = [...richness.keys()].filter((c) => richness[c]! > 0).sort((a, b) => richness[b]! - richness[a]! || a - b);
  const chosen: number[] = [];
  for (const c of ranked) {
    if (chosen.length === 7) break;
    if (chosen.every((o) => grid.angle(o, c) > 0.55)) chosen.push(c);
  }
  return chosen.map((cell, i) => ({ cell, year: FIRST_YEAR + (i === 0 ? 0 : 10 * sim.rng.int(130)) }));
}

function settleCradle(sim: Sim, cell: number): void {
  if (sim.claimed[cell]! >= 0) return;
  const ground = sim.land.causeOf(cell, "soil");
  const dawn = sim.record("domestication", cell, "Seeds kept for spring",
    "Gatherers here noticed that the fattest grains, saved and buried, came back fatter. Within a few lifetimes they had stopped moving.", [ground]);
  const tongue = sim.tongues.root(sim.year, dawn), id = sim.peoples.length, name = sim.tongues.peopleName(tongue.id, sim.rng);
  const cause = sim.record("people", cell, `The ${name} settle`, "Bands that had wandered the same valleys for ten thousand years began to call themselves one people.", [dawn]);
  sim.peoples.push({ id, name, tongue: tongue.id, parent: -1, year: sim.year, homeland: sim.towns.length, faith: -1, cause });
  found(sim, cell, id, null, [cause]);
}

const settlementOf = ({ id, cell, site, founded, ended, names, cause, river, coastal, population, polity, people, faith, walls, burned, monuments }: Town) =>
  ({ id, cell, site, founded, ended, names, cause, river, coastal, population, polity, people, faith, walls, burned, monuments });
const polityOf = ({ id, name, founded, ended, capital, people, hue, cause }: Realm) => ({ id, name, founded, ended, capital, people, hue, cause });
