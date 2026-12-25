import { Rng } from "../core/rng";
import { CONCEPTS, type Concept, type Tongue } from "./people";
import { bare, describe, EPITHETS, headFirst, isQuality, isUnfit, PARAPHRASES } from "./tongue-gloss";
import {
  clip, distinctSpelling, ipa, isConsonant, isObstruent, isVowel, join, legalOnset, nearest, RESPELLINGS, shorten, spell, stressed, tidy, vowelsIn,
  type Phone, type Spelling, type Stress, type Word,
} from "./tongue-phones";
import { phonology, TYPE_COUNT } from "./tongue-roots";
import { applyRule, ruleById, RULES, type Rule } from "./tongue-rules";

export type NameKind = "place" | "person" | "god" | "people" | "polity" | "river" | "range" | "tongue";
type EndingKind = "place" | "person" | "god" | "folk" | "land";

/** Where a language got its word for something. */
export interface WordOrigin {
  how: "root" | "inherited" | "borrowed" | "compound" | "coined";
  /** Tongue it was inherited or borrowed from. */
  from?: number;
  parts?: Concept[];
}
export interface Entry { phones: Word; text: string; origin: WordOrigin }

export interface NamePart { meaning: string; concept: Concept | null; tongue: number; phones: Word; text: string }
export interface FormStage { tongue: number; year: number; how: "coined" | "worn" | "adapted"; phones: Word; text: string }
/** Everything needed to explain a name, as plain data. The last stage is the name in use. */
export interface NameForm { kind: NameKind; gloss: string; parts: NamePart[]; stages: FormStage[] }
export interface Name { text: string; gloss: string; form: NameForm }
export interface PersonName extends Name { given: string; epithet: string | null }

/** A tongue with its whole grammar. Plain data, so it survives structured cloning as an element of `History.tongues`. */
export interface Speech extends Tongue {
  words: Record<Concept, Entry>;
  spelling: Spelling;
  stress: Stress;
  /** "Ford-wolf" rather than "wolf-ford". */
  headFirst: boolean;
  link: Phone;
  endings: Record<EndingKind, Word>;
  /** Sound laws, in order, that separate it from its parent. */
  rules: string[];
  self: NameForm;
  given: NameForm[];
}

/** One sound change at work. `ipa` tells apart steps that the spelling does not show. */
export interface Step { rule: string; note: string; year: number; from: string; to: string; ipa: string }
export interface EtymologyStage { tongue: number; tongueName: string; year: number; how: FormStage["how"]; text: string; ipa: string; steps: Step[] }
export interface Etymology {
  text: string;
  gloss: string;
  kind: NameKind;
  parts: { meaning: string; concept: Concept | null; tongue: number; text: string; ipa: string }[];
  stages: EtymologyStage[];
}
export interface Cognate { tongue: number; text: string; cognate: boolean; origin: WordOrigin }

interface Change { rule: string; note: string; phones: Word }
type Sounds = Pick<Speech, "spelling" | "stress" | "link" | "endings">;
interface Shape { inventory: Set<Phone>; onsets: Set<string>; medials: Set<string>; finals: Set<string>; open: boolean }

const LIMITS: Record<NameKind, readonly [number, number]> = {
  place: [4, 11], person: [3, 10], god: [3, 10], people: [4, 11], polity: [4, 12], river: [3, 11], range: [4, 11], tongue: [4, 10],
};
const ENDING_MEANINGS: Record<EndingKind, string> = { place: "place of", person: "one who is", god: "divine one of", folk: "folk of", land: "land of" };
const BRIEF = new Set<Concept>(["river", "ford", "hill", "town", "house", "fort", "king", "god", "new", "old", "great", "small", "high", "low", "red", "white", "black", "holy"]);
const TRADED: readonly Concept[] = ["market", "harbour", "temple", "horse", "iron", "copper", "gold", "salt", "wall", "king", "fort", "god", "bridge", "grain", "sea", "tomb"];
const HEROIC: readonly Concept[] = [
  "wolf", "eagle", "bull", "horse", "serpent", "star", "sun", "moon", "stone", "iron", "gold", "victory", "peace", "king", "people", "fire", "storm", "sea", "winter",
  "tree", "god", "great", "holy", "white", "red", "black", "new", "high",
];
const DIVINE: readonly Concept[] = ["sun", "moon", "star", "storm", "sea", "river", "mountain", "fire", "grain", "winter", "tree", "horse", "bull", "serpent", "eagle", "victory", "peace", "tomb", "spring"];
const HOMELY: readonly Concept[] = ["river", "sea", "hill", "mountain", "forest", "plain", "marsh", "desert", "island", "stone", "horse", "wolf", "bull", "eagle", "sun", "star", "salt", "north", "south", "east", "west", "high", "red", "old"];
const WATERY: readonly Concept[] = ["white", "black", "red", "green", "great", "old", "holy", "small", "lost", "fish", "serpent", "god", "stone", "salt", "gold", "winter", "forest", "bull", "moon"];
const LOFTY: readonly Concept[] = ["white", "black", "red", "high", "old", "great", "holy", "winter", "eagle", "storm", "god", "stone", "iron", "north", "west", "star", "wall", "lost"];

const same = (a: Word, b: Word) => a.length === b.length && a.every((p, i) => p === b[i]);
const key = (w: Word) => w.join("");
const letters = (text: string) => [...text].length;
const legible = (text: string) => !/[aeiouy]{4}|[^aeiouy']{5}|^[^aeiouy']{4}|[^aeiouy']{4}$/.test(text.normalize("NFD").replace(/\p{M}/gu, "").replace(/ø/g, "o").toLowerCase());
const lastOf = (form: NameForm) => form.stages.at(-1)!;

function shapeOf(words: readonly Word[]): Shape {
  const onsets = new Set<string>(), medials = new Set<string>(), finals = new Set<string>();
  for (const w of words) {
    const runs = key(w).split(/[aeiouyøæəāēīōū]/);
    onsets.add(runs[0]);
    finals.add(runs.at(-1)!);
    runs.slice(1, -1).forEach((r) => medials.add(r));
  }
  return { inventory: new Set(words.flat()), onsets, medials, finals, open: words.filter((w) => isVowel(w.at(-1))).length > words.length * 0.7 };
}

/** A pair is easy if the borrowers close syllables with its first sound; anything longer must already be familiar. */
const fitsInside = (run: Word, shape: Shape) =>
  shape.medials.has(key(run)) || (run.length === 2 && [...shape.medials].some((m) => m.length > 1 && (m[0] === run[0] || (!isObstruent(m[0]) && !isObstruent(run[0])))));

/** Drops the weakest inner syllable, or the last sound when none is left to drop. */
function contract(w: Word, habit: Stress): Word {
  const s = stressed(w, habit), first = w.findIndex(isVowel), last = w.findLastIndex(isVowel);
  const weak = w.findLastIndex((p, i) => isVowel(p) && i !== s && i !== first && i !== last);
  if (weak < 0) return tidy(w.slice(0, -1));
  const short = tidy(w.toSpliced(weak, 1));
  return short.length < w.length ? short : tidy(w.toSpliced(weak - 1, 2));
}

function extend(w: Word, min: number, t: Sounds): Word {
  const longer = [...Object.values(t.endings), ["n", "a"]].map((e) => join(w, e, t.link));
  return longer.find((x) => { const text = spell(x, t.spelling); return letters(text) >= min && legible(text) && !isUnfit(text); }) ?? longer.at(-1)!;
}

/** Speakers disguise a word they would rather not say, as "gosh" does. */
function deform(w: Word, t: Sounds): Word {
  const disguises = w.flatMap((p, i) => isVowel(p) ? [..."aoeiu"].filter((v) => v !== shorten(p)).map((v) => tidy(w.toSpliced(i, 1, v))) : []);
  return disguises.find((x) => !isUnfit(spell(x, t.spelling))) ?? tidy([...w, t.link]);
}

/** Makes a name usable: long enough to notice, short enough to say, and free of unlucky echoes. */
function fit(start: Word, kind: NameKind, t: Sounds): Change[] {
  const [min, max] = LIMITS[kind], changes: Change[] = [];
  let w = start;
  const change = (rule: string, note: string, phones: Word) => { w = phones; changes.push({ rule, note, phones }); };
  for (let tries = 0; tries < 16; tries++) {
    const text = spell(w, t.spelling);
    if (letters(text) > max || !legible(text)) change("clipped", "a mouthful, so everyday speech clipped it", contract(w, t.stress));
    else if (letters(text) < min) change("extended", "too short to stand alone, so an old ending was added", extend(w, min, t));
    else if (isUnfit(text)) change("taboo", "a vowel was altered to avoid an unlucky echo", deform(w, t));
    else break;
  }
  return changes;
}

/** Carries a name through every sound law of a daughter tongue, then through the wear that names get beyond ordinary words. */
function wear(start: Word, kind: NameKind, t: Speech): Change[] {
  const changes: Change[] = [];
  let w = start;
  const change = (rule: string, note: string, phones: Word) => {
    if (same(phones, w)) return;
    w = phones;
    changes.push({ rule, note, phones });
  };
  for (const id of t.rules) change(id, ruleById(id).note, applyRule(ruleById(id), w, t.stress));
  if (vowelsIn(w) >= 4) change("worn", "a weak middle vowel was worn away by daily use", contract(w, t.stress));
  return [...changes, ...fit(w, kind, t)];
}

/** Rebuilds a foreign word from the nearest sounds and syllables the borrowers have. */
function adapt(start: Word, t: Sounds, shape: Shape): Change[] {
  const changes: Change[] = [];
  let w = start;
  const foreign = [...new Set(w)].filter((p) => !shape.inventory.has(p));
  if (foreign.length) {
    const swaps = foreign.map((p) => [p, nearest(p, shape.inventory)] as const), to = new Map(swaps);
    w = tidy(w.map((p) => to.get(p) ?? p));
    const show = (p: Phone) => spell([p], t.spelling).toLowerCase() || "the catch in the throat";
    const heard = swaps.filter(([a, b]) => show(a) !== show(b)).map(([a, b]) => `${show(a)} as ${show(b)}`);
    changes.push({ rule: "substitution", note: heard.length ? `the newcomers lacked some of its sounds and said ${heard.join(", ")}` : "the newcomers said it with their own nearest sounds", phones: w });
  }
  const before = w, out: Phone[] = [];
  for (let i = 0; i < w.length;) {
    let end = i;
    while (end < w.length && !isVowel(w[end])) end++;
    const run = w.slice(i, end), first = i === 0, last = end === w.length;
    if (first && run.length > 1 && !shape.onsets.has(key(run))) out.push(run[0], shorten(w[end]), ...run.slice(1));
    else if (last && run.length && !shape.finals.has(key(run)) && (shape.open || run.length > 1)) out.push(...(shape.open ? [...run, t.link] : run.slice(0, 1)));
    else if (!first && !last && run.length > 1 && !fitsInside(run, shape)) out.push(...(isObstruent(run[0]) ? [run[0], t.link] : []), ...run.slice(1));
    else out.push(...run);
    if (!last) out.push(w[end]);
    i = end + 1;
  }
  w = tidy(out);
  if (!same(before, w)) changes.push({ rule: "resyllabified", note: "its syllables were reshaped to fit the newcomers' habits of speech", phones: w });
  return changes;
}

/** All the languages of a world, with the names built from them. */
export class Tongues {
  readonly list: Speech[] = [];
  private readonly shapes = new Map<number, Shape>();

  constructor(private readonly rng: Rng) {}

  /** Rebuilds the engine from `list` after it has crossed a worker boundary. */
  static from(list: readonly Tongue[]): Tongues {
    const tongues = new Tongues(new Rng("reader"));
    tongues.list.push(...(list as readonly Speech[]));
    return tongues;
  }

  root(year: number, cause: number): Speech {
    const id = this.list.length, rng = this.rng.fork(`tongue/${id}`), nth = this.list.filter((t) => t.parent < 0).length;
    const lap = this.rng.fork(`types/${Math.floor(nth / TYPE_COUNT)}`);
    const order = Array.from({ length: TYPE_COUNT }, (_, type) => ({ type, at: lap.next() })).sort((a, b) => a.at - b.at);
    const { coin, stress, spelling, endings } = phonology(order[nth % TYPE_COUNT].type, rng.fork("sounds"));
    const taken = new Set<string>(), words = {} as Record<Concept, Entry>;
    for (const c of CONCEPTS) {
      const phones = this.fresh(() => coin(rng, BRIEF.has(c)), spelling, taken);
      words[c] = { phones, text: spell(phones, spelling), origin: { how: "root" } };
    }
    const shuffled = endings.map((e) => ({ e, at: rng.next() })).sort((a, b) => a.at - b.at).map((x) => x.e);
    const [place, person, god, folk, land] = shuffled;
    return this.christen({
      id, parent: -1, year, cause, words, spelling, stress, headFirst: rng.chance(0.4), link: rng.pick(["a", "a", "e", "i", "o", "u"]),
      endings: { place, person, god, folk, land }, rules: [],
    }, rng);
  }

  diverge(parentId: number, year: number, cause: number, contact?: number): Speech {
    const id = this.list.length, rng = this.rng.fork(`tongue/${id}`), parent = this.list[parentId];
    const { rules, phones } = this.drift(parent, year, rng), spelling = this.respell(parent.spelling, rng);
    const endings = Object.fromEntries(Object.entries(parent.endings).map(([k, e]) => {
      const worn = rules.reduce<Word>((w, r) => applyRule(r, w, parent.stress), e);
      return [k, worn.some(isVowel) ? worn : e];
    })) as Speech["endings"];
    const sounds: Sounds = { spelling, stress: parent.stress, link: parent.link, endings };
    const shape = shapeOf(Object.values(phones)), taken = new Set<string>(), words = {} as Record<Concept, Entry>;
    const settle = (c: Concept, w: Word, origin: WordOrigin) => { const text = spell(w, spelling); taken.add(bare(text)); words[c] = { phones: w, text, origin }; };
    const usable = (w: Word) => { const text = spell(w, spelling); return w.length > 1 && !taken.has(bare(text)) && !isUnfit(text) && legible(text); };

    const lost: Concept[] = [];
    for (const c of CONCEPTS) {
      if (usable(phones[c]) && !rng.chance(0.04)) settle(c, phones[c], { how: "inherited", from: parentId });
      else lost.push(c);
    }
    const loans = contact === undefined ? [] : TRADED.filter(() => rng.chance(0.25));
    for (const c of loans) {
      const w = adapt(this.list[contact!].words[c].phones, sounds, shape).at(-1)?.phones ?? this.list[contact!].words[c].phones;
      if (w.length < 8 && usable(w)) settle(c, w, { how: "borrowed", from: contact });
    }
    const pool = CONCEPTS.filter((c) => words[c]?.origin.how === "inherited").map((c) => words[c].phones);
    for (const c of lost) {
      if (words[c]) continue;
      const parts = PARAPHRASES[c], [head, modifier] = (parts ?? []).map((p) => words[p]?.phones);
      const compound = head && modifier && (parent.headFirst ? join(head, clip(modifier), parent.link) : join(clip(modifier), head, parent.link));
      if (compound && compound.length < 7 && usable(compound)) settle(c, compound, { how: "compound", parts: [...parts!] });
      else settle(c, this.fresh(() => blend(rng.pick(pool), rng.pick(pool)), spelling, taken), { how: "coined" });
    }
    return this.christen({
      id, parent: parentId, year, cause, words, spelling, stress: parent.stress, link: parent.link, endings, rules: rules.map((r) => r.id),
      headFirst: rng.chance(0.06) ? !parent.headFirst : parent.headFirst,
    }, rng, parent);
  }

  word(tongueId: number, concept: Concept): string { return this.list[tongueId].words[concept].text; }

  placeName(tongueId: number, concepts: readonly Concept[], rng: Rng, year?: number): Name {
    const ending = concepts.length === 1 || (concepts.length === 2 && rng.chance(0.15)) ? "place" : null;
    return this.compose(tongueId, "place", concepts, describe(concepts), rng, ending, year);
  }

  riverName(tongueId: number, rng: Rng, about: Concept = rng.pick(WATERY), year?: number): Name {
    return this.feature(tongueId, "river", about, rng, year);
  }

  rangeName(tongueId: number, rng: Rng, about: Concept = rng.pick(LOFTY), year?: number): Name {
    return this.feature(tongueId, "range", about, rng, year);
  }

  peopleName(tongueId: number, rng: Rng, about: Concept = rng.pick(HOMELY), year?: number): Name {
    return this.compose(tongueId, "people", [about], describe([about], "people"), rng, "folk", year);
  }

  godName(tongueId: number, rng: Rng, domain: Concept = rng.pick(DIVINE), year?: number): Name {
    const title = rng.pick<Concept | null>([null, null, "great", "holy", "king", "old"]);
    const gloss = describe([domain], title === "king" ? "king" : title ? `${title} one` : "god");
    return this.compose(tongueId, "god", title ? [domain, title] : [domain], gloss, rng, title ? null : "god", year);
  }

  personName(tongueId: number, rng: Rng, epithetChance = 0.35): PersonName {
    const form = rng.pick(this.list[tongueId].given), given = lastOf(form).text, epithet = rng.chance(epithetChance) ? rng.pick(EPITHETS) : null;
    return { text: epithet ? `${given} ${epithet}` : given, given, epithet, gloss: form.gloss, form };
  }

  /** Names a realm after its capital, its people or its founder. */
  polityName(tongueId: number, base: NameForm, rng: Rng, year?: number): Name {
    const t = this.list[tongueId], root = lastOf(this.carryName(base, tongueId, year).form), great = rng.chance(0.2);
    const stem: NamePart = { meaning: root.text, concept: null, tongue: tongueId, phones: root.phones, text: root.text };
    const folk = t.endings.folk, bareStem = !great && key(root.phones).endsWith(key(folk)) && root.phones.length > folk.length + 2;
    const extra = great ? this.part(t, "great") : this.ending(t, "land");
    const phones = great && !t.headFirst ? join(extra.phones, stem.phones, t.link) : join(bareStem ? root.phones.slice(0, -folk.length) : root.phones, extra.phones, t.link);
    const parts = great && !t.headFirst ? [extra, stem] : [stem, extra];
    return this.coin(t, "polity", great ? `great ${root.text}` : `land of ${root.text}`, parts, phones, year);
  }

  /** The name after its speakers' own language has changed from one stage of a line to a later one. */
  evolveName(form: NameForm, fromTongueId: number, toTongueId: number, year?: number): Name {
    const path = this.lineage(toTongueId);
    if (!path.includes(fromTongueId)) throw new Error(`tongue ${toTongueId} does not descend from ${fromTongueId}; use adaptName`);
    const steps = path.slice(path.indexOf(fromTongueId) + 1);
    return named(steps.reduce((f, id) => this.advance(f, id, "worn", id === toTongueId ? year : undefined), form));
  }

  /** The name as speakers of another tongue render it. */
  adaptName(form: NameForm, toTongueId: number, year?: number): Name {
    return named(lastOf(form).tongue === toTongueId ? form : this.advance(form, toTongueId, "adapted", year));
  }

  /** Evolves the name if the tongue descends from its own, and adapts it otherwise. */
  carryName(form: NameForm, toTongueId: number, year?: number): Name {
    const from = lastOf(form).tongue;
    return this.lineage(toTongueId).includes(from) ? this.evolveName(form, from, toTongueId, year) : this.adaptName(form, toTongueId, year);
  }

  explain(form: NameForm): Etymology {
    const stages = form.stages.map((stage, k): EtymologyStage => {
      const t = this.list[stage.tongue], before = form.stages[k - 1];
      const base = { tongue: t.id, tongueName: t.name, year: stage.year, how: stage.how, text: stage.text, ipa: ipa(stage.phones) };
      if (!before) return { ...base, steps: [] };
      const respelt = spell(before.phones, t.spelling), changes = this.changes(before.phones, form.kind, t, stage.how);
      const texts = [before.text, respelt, ...changes.map((c) => spell(c.phones, t.spelling))];
      const all = [{ rule: "spelling", note: `written the ${t.name} way`, phones: before.phones }, ...changes].slice(before.text === respelt ? 1 : 0);
      const skipped = texts.length - 1 - all.length, span = stage.year - before.year;
      const steps = all.map(({ rule, note, phones }, i) => ({
        rule, note, year: Math.round(before.year + span * (i + 1) / all.length), from: texts[i + skipped], to: texts[i + skipped + 1], ipa: ipa(phones),
      }));
      return { ...base, steps };
    });
    const parts = form.parts.map(({ phones, ...p }) => ({ ...p, ipa: ipa(phones) }));
    return { text: lastOf(form).text, gloss: form.gloss, kind: form.kind, parts, stages };
  }

  /** The word for one concept in every language of the family; `cognate` is false where the inherited word was replaced. */
  cognates(concept: Concept, tongueId: number): Cognate[] {
    const ancestor = this.lineage(tongueId)[0], source = this.sourceOf(concept, tongueId);
    return this.list.filter((t) => this.lineage(t.id)[0] === ancestor).map((t) => {
      const { text, origin } = t.words[concept];
      return { tongue: t.id, text, cognate: this.sourceOf(concept, t.id) === source, origin };
    });
  }

  /** Ids from the root language down to this one. */
  lineage(tongueId: number): number[] {
    const path: number[] = [];
    for (let at = tongueId; at >= 0; at = this.list[at].parent) path.unshift(at);
    return path;
  }

  /** Sound laws separating a tongue from its parent, in the order they applied. */
  soundLaws(tongueId: number): { rule: string; note: string }[] {
    return this.list[tongueId].rules.map((id) => ({ rule: id, note: ruleById(id).note }));
  }

  /** Tongue in which the present word for a concept entered the line. */
  private sourceOf(concept: Concept, tongueId: number): number {
    const { how, from } = this.list[tongueId].words[concept].origin;
    return how === "inherited" ? this.sourceOf(concept, from!) : tongueId;
  }

  private shape(t: Speech): Shape {
    const known = this.shapes.get(t.id) ?? shapeOf(Object.values(t.words).map((e) => e.phones));
    this.shapes.set(t.id, known);
    return known;
  }

  private changes(phones: Word, kind: NameKind, t: Speech, how: FormStage["how"]): Change[] {
    if (how === "worn") return wear(phones, kind, t);
    const adapted = adapt(phones, t, this.shape(t));
    return [...adapted, ...fit(adapted.at(-1)?.phones ?? phones, kind, t)];
  }

  private advance(form: NameForm, tongueId: number, how: "worn" | "adapted", year?: number): NameForm {
    const t = this.list[tongueId], before = lastOf(form), phones = this.changes(before.phones, form.kind, t, how).at(-1)?.phones ?? before.phones;
    const stage: FormStage = { tongue: tongueId, year: Math.max(before.year, year ?? t.year), how, phones, text: spell(phones, t.spelling) };
    return { ...form, stages: [...form.stages, stage] };
  }

  private fresh(coin: () => Word, spelling: Spelling, taken: Set<string>): Word {
    for (let tries = 0; ; tries++) {
      const w = coin(), text = spell(w, spelling), id = bare(text);
      if (tries < 400 && (w.length < 2 || /([rl]).{1,3}\1/.test(key(w)) || taken.has(id) || isUnfit(text) || !legible(text) || letters(text) > 8)) continue;
      taken.add(id);
      return w;
    }
  }

  /** Picks sound laws one at a time, each judged on the lexicon the last one left behind. */
  private drift(parent: Speech, year: number, rng: Rng): { rules: Rule[]; phones: Record<Concept, Word> } {
    const wanted = Math.max(3, Math.min(8, Math.round((year - parent.year) / 250) + 1 + rng.int(3)));
    const elsewhere = new Set(this.list.filter((t) => t.parent === parent.id).flatMap((t) => t.rules)), recent = new Set(parent.rules);
    const rules: Rule[] = [];
    let words: Word[] = CONCEPTS.map((c) => parent.words[c].phones);
    let candidates = [...RULES];
    while (rules.length < wanted && candidates.length) {
      const rule = rng.weighted(candidates, (r) => r.weight * (elsewhere.has(r.id) ? 0.2 : 1) * (recent.has(r.id) ? 0.3 : 1));
      candidates = candidates.filter((r) => r !== rule);
      const next = words.map((w) => applyRule(rule, w, parent.stress)), hits = next.filter((w, i) => !same(w, words[i])).length;
      const merged = new Set(words.map(key)).size - new Set(next.map(key)).size, size = next.reduce((n, w) => n + w.length, 0) / next.length;
      if (hits < 6 || hits > 45 || merged > 5 || (size < 3 && size < words.reduce((n, w) => n + w.length, 0) / words.length)) continue;
      rules.push(rule);
      words = next;
    }
    return { rules, phones: Object.fromEntries(CONCEPTS.map((c, i) => [c, words[i]])) as Record<Concept, Word> };
  }

  private respell(base: Spelling, rng: Rng): Spelling {
    const changed = Object.entries(RESPELLINGS).filter(() => rng.chance(0.15)).map(([p, ways]) => [p, rng.pick(ways)]);
    return distinctSpelling({ ...base, ...Object.fromEntries(changed) });
  }

  /** Gives a finished tongue its own name and its stock of given names, then admits it to the list. */
  private christen(draft: Omit<Speech, "name" | "self" | "given">, rng: Rng, parent?: Speech): Speech {
    const t: Speech = { ...draft, name: "", self: { kind: "tongue", gloss: "", parts: [], stages: [] }, given: [] };
    this.list.push(t);
    const used = new Set(this.list.map((x) => bare(x.name)));
    const inherited = parent && rng.chance(0.6) ? this.evolveName(parent.self, parent.id, t.id) : null;
    const invent = () => { const about = rng.pick(HOMELY); return this.compose(t.id, "tongue", [about], describe([about], "speech"), rng, "folk"); };
    let self = inherited ?? invent();
    for (let tries = 0; used.has(bare(self.text)) && tries < 60; tries++) self = invent();

    const kept = parent ? parent.given.filter(() => rng.chance(0.75)).map((g) => this.evolveName(g, parent.id, t.id)) : [];
    const given = new Map(kept.map((n) => [bare(n.text), n.form]));
    for (let tries = 0; given.size < 16 && tries < 80; tries++) {
      const first = rng.pick(HEROIC), second = rng.chance(0.45) ? rng.pick(HEROIC.filter((c) => c !== first && !(isQuality(c) && isQuality(first)))) : null;
      const concepts = second ? [first, second] : [first];
      const n = this.compose(t.id, "person", concepts, describe(concepts, "one"), rng, second ? null : "person");
      if (letters(n.text) <= 8) given.set(bare(n.text), given.get(bare(n.text)) ?? n.form);
    }
    const named: Speech = { ...t, name: self.text, self: self.form, given: [...given.values()] };
    this.list[t.id] = named;
    return named;
  }

  private part(t: Speech, concept: Concept): NamePart {
    const { phones, text } = t.words[concept];
    return { meaning: concept, concept, tongue: t.id, phones, text };
  }

  private ending(t: Speech, kind: EndingKind): NamePart {
    return { meaning: ENDING_MEANINGS[kind], concept: null, tongue: t.id, phones: t.endings[kind], text: `-${spell(t.endings[kind], t.spelling).toLowerCase()}` };
  }

  private feature(tongueId: number, kind: "river" | "range", about: Concept, rng: Rng, year?: number): Name {
    const head = kind === "river" ? "river" : "mountain", plain = rng.chance(0.5);
    const gloss = kind === "river" ? describe([head, about]) : describe([about], "mountains");
    return plain ? this.compose(tongueId, kind, [about], gloss, rng, "place", year) : this.compose(tongueId, kind, [head, about], gloss, rng, null, year);
  }

  /** Tries the full compound first, then ever more clipped ones, and keeps the first that makes a good name. */
  private compose(tongueId: number, kind: NameKind, concepts: readonly Concept[], gloss: string, rng: Rng, ending: EndingKind | null, year?: number): Name {
    const t = this.list[tongueId], ordered = headFirst(concepts).map((c) => this.part(t, c)), stems = t.headFirst ? ordered : ordered.toReversed();
    const suffix = ending ? [this.ending(t, ending)] : [], parts = [...stems, ...suffix], [min, max] = LIMITS[kind], head = ordered[0];
    const { open } = this.shape(t), build = (cut: (p: NamePart) => boolean) => parts.map((p) => cut(p) ? clip(p.phones, open) : p.phones).reduce((a, b) => join(a, b, t.link));
    const drafts = [() => false, (p: NamePart) => stems.includes(p) && p !== head, (p: NamePart) => stems.includes(p)].map(build);
    const start = concepts.length > 1 && rng.chance(open ? 0.15 : 0.35) ? 1 : 0;
    const good = drafts.slice(start).find((w) => { const n = letters(spell(w, t.spelling)); return n >= min && n <= max - 1 && !fit(w, kind, t).length; });
    return this.coin(t, kind, gloss, parts, good ?? drafts[2], year);
  }

  private coin(t: Speech, kind: NameKind, gloss: string, parts: NamePart[], draft: Word, year = t.year): Name {
    const phones = fit(draft, kind, t).at(-1)?.phones ?? draft;
    return named({ kind, gloss, parts, stages: [{ tongue: t.id, year, how: "coined", phones, text: spell(phones, t.spelling) }] });
  }
}

const named = (form: NameForm): Name => ({ text: lastOf(form).text, gloss: form.gloss, form });

/** A new word in familiar shape: the opening of one with the remainder of another. */
function blend(a: Word, b: Word): Word {
  const opening = a.slice(0, a.findIndex(isVowel)), rest = b.slice(b.findIndex(isVowel));
  return legalOnset(opening) && isConsonant(opening[0]) ? tidy([...opening, ...rest]) : tidy(rest);
}
