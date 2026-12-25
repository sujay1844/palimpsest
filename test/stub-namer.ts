import type { Rng } from "../src/core/rng";
import type { Tongue } from "../src/sim/people";
import type { Named, Namer } from "../src/sim/history/state";

const syllables = ["ka", "ru", "mi", "to", "sel", "ven", "dor", "ash", "li", "pen", "gor", "tha"];
const word = (rng: Rng, n: number) => { const s = Array.from({ length: n }, () => rng.pick(syllables)).join(""); return s[0]!.toUpperCase() + s.slice(1); };

/** Stands in for the language engine so that history can be tested alone. */
export class StubNamer implements Namer {
  readonly list: Tongue[] = [];
  root(year: number, cause: number, parent = -1): Tongue {
    const t = { id: this.list.length, name: `T${this.list.length}`, parent, year, cause };
    this.list.push(t);
    return t;
  }
  diverge(parent: number, year: number, cause: number): Tongue { return this.root(year, cause, parent); }
  placeName(_: number, concepts: string[], rng: Rng) { const text = word(rng, 2 + rng.int(2)); return { text, gloss: concepts.join(" "), form: text }; }
  evolveName(form: unknown): Named { const text = String(form).replace(/[aeiou]$/, "") || "Ash"; return { text, form: text }; }
  adaptName(form: unknown): Named { const text = String(form).replace("k", "g"); return { text, form: text }; }
  personName(_: number, rng: Rng) { return word(rng, 2); }
  godName(_: number, rng: Rng) { return word(rng, 2); }
  peopleName(_: number, rng: Rng) { return word(rng, 2); }
  polityName(_: number, base: Named) { return base.text; }
}
