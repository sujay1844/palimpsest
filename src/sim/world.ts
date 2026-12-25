import { Rng } from "../core/rng";
import { simulateHistory } from "./history";
import type { Namer } from "./history/state";
import type { World } from "./people";
import { growPlanet, type Planet, type Progress } from "./planet";
import { Tongues, type NameForm } from "./tongues";

/** Lets history name things through the language engine while keeping every name's etymology attached. */
class HistoryNamer implements Namer {
  constructor(private readonly tongues: Tongues) {}
  get list() { return this.tongues.list; }
  root(year: number, cause: number) { return this.tongues.root(year, cause); }
  diverge(parent: number, year: number, cause: number, contact?: number) { return this.tongues.diverge(parent, year, cause, contact); }
  placeName(...args: Parameters<Namer["placeName"]>) { return this.tongues.placeName(...args); }
  evolveName(form: unknown, from: number, to: number, year: number) { return this.tongues.evolveName(form as NameForm, from, to, year); }
  adaptName(form: unknown, to: number, year: number) { return this.tongues.adaptName(form as NameForm, to, year); }
  personName(tongue: number, rng: Rng) { return this.tongues.personName(tongue, rng).text; }
  godName(tongue: number, rng: Rng) { return this.tongues.godName(tongue, rng).text; }
  peopleName(tongue: number, rng: Rng) { return this.tongues.peopleName(tongue, rng).text; }
  polityName(tongue: number, base: { form: unknown }, rng: Rng, year: number) { return this.tongues.polityName(tongue, base.form as NameForm, rng, year).text; }
}

export function peoplePlanet(planet: Planet, progress: (share: number) => void = () => {}): World {
  const rng = new Rng(`${planet.seed}/history`), tongues = new Tongues(rng.fork("tongues"));
  return { ...planet, history: simulateHistory(planet, new HistoryNamer(tongues), rng, progress) };
}

/** Everything, from molten rock to the present day. */
export function growWorld(seed: string, progress: Progress = () => {}, level?: number, coarse?: number): World {
  const planet = growPlanet(seed, (stage, share) => progress(stage, share * 0.5), level, coarse);
  return peoplePlanet(planet, (share) => progress("Living six thousand years", 0.5 + share * 0.5));
}
