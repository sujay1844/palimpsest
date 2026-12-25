import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { CONCEPTS, type Concept } from "../src/sim/people";
import { bare, isUnfit } from "../src/sim/tongue-gloss";
import { isVowel, spell, stressed, type Word } from "../src/sim/tongue-phones";
import { applyRule, ruleById } from "../src/sim/tongue-rules";
import { Tongues, type NameForm, type Speech } from "../src/sim/tongues";

/** Roots, then daughters of randomly chosen earlier tongues, some in contact with a stranger. */
function babel(seed: string, roots = 8, total = 60): Tongues {
  const tongues = new Tongues(new Rng(seed)), r = new Rng(`${seed}/tree`);
  for (let i = 0; i < roots; i++) tongues.root(-6000, 0);
  while (tongues.list.length < total) {
    const parent = r.pick(tongues.list);
    tongues.diverge(parent.id, Math.min(0, parent.year + 300 + r.int(1500)), 0, r.chance(0.4) ? r.int(tongues.list.length) : undefined);
  }
  return tongues;
}

function names(tongues: Tongues, count: number, seed: string): NameForm[] {
  const r = new Rng(seed);
  return Array.from({ length: count }, (_, i) => {
    const id = i % tongues.list.length, about = [r.pick(CONCEPTS), r.pick(CONCEPTS)].slice(0, 1 + r.int(2)) as Concept[];
    const makers = [
      () => tongues.placeName(id, about, r), () => tongues.placeName(id, about, r), () => tongues.placeName(id, about, r), () => tongues.godName(id, r),
      () => tongues.peopleName(id, r), () => tongues.riverName(id, r), () => tongues.rangeName(id, r), () => tongues.personName(id, r),
      () => tongues.polityName(id, tongues.peopleName(id, r).form, r),
    ];
    return r.pick(makers)().form;
  });
}

const textOf = (f: NameForm) => f.stages.at(-1)!.text;
const consonantRuns = (w: Word) => w.join("").split(/[aeiouyøæəāēīōū]/);
const worlds = ["one", "two", "three"].map((seed) => babel(seed));
const daughters = (t: Tongues) => t.list.filter((x) => x.parent >= 0);

/** Every name in every world, as coined, inherited by each child tongue, and borrowed by a stranger. */
const forms = worlds.flatMap((w, k) => names(w, 1500, `names/${k}`).flatMap((form) => {
  const at = form.stages.at(-1)!.tongue;
  return [form, ...w.list.filter((t) => t.parent === at).map((t) => w.evolveName(form, at, t.id).form), w.adaptName(form, (at + 7) % w.list.length).form];
}));

test("the same seed gives the same tongues and names, whatever else the caller draws", () => {
  const again = babel("one");
  expect(again.list).toEqual(worlds[0].list);
  expect(names(again, 200, "n").map(textOf)).toEqual(names(worlds[0], 200, "n").map(textOf));
  expect(babel("other").list[0].words.river.text).not.toBe(worlds[0].list[0].words.river.text);
});

describe("lexicon", () => {
  test("every concept has its own word in every tongue", () => {
    for (const { list } of worlds) for (const t of list) {
      expect(new Set(CONCEPTS.map((c) => t.words[c].phones.join(""))).size).toBe(CONCEPTS.length);
      for (const c of CONCEPTS) expect(t.words[c].text).toBe(spell(t.words[c].phones, t.spelling));
    }
  });
  test("language names are unique, and roots differ in sound", () => {
    for (const { list } of worlds) {
      expect(new Set(list.map((t) => bare(t.name))).size).toBe(list.length);
      const inventories = list.filter((t) => t.parent < 0).map((t) => [...new Set(CONCEPTS.flatMap((c) => t.words[c].phones))].sort().join(""));
      expect(new Set(inventories).size).toBe(inventories.length);
    }
  });
});

describe("sound laws", () => {
  const inherited = (t: Speech) => CONCEPTS.filter((c) => t.words[c].origin.how === "inherited");
  test("have no exceptions among inherited words", () => {
    for (const w of worlds) for (const t of daughters(w)) {
      expect(t.rules.length).toBeGreaterThan(1);
      expect(inherited(t).length).toBeGreaterThan(CONCEPTS.length / 2);
      for (const c of inherited(t)) {
        const derived = t.rules.reduce<Word>((x, id) => applyRule(ruleById(id), x, t.stress), w.list[t.parent].words[c].phones);
        expect(t.words[c].phones).toEqual(derived);
      }
    }
  });
  test("treat a sound alike wherever its surroundings match", () => {
    const seen = new Map<string, string>();
    let repeats = 0;
    for (const w of worlds) for (const t of daughters(w)) for (const id of t.rules) for (const c of CONCEPTS) {
      const x = w.list[t.parent].words[c].phones, s = stressed(x, t.stress);
      x.forEach((p, i) => {
        const around = Array.from({ length: 7 }, (_, k) => x[i + k - 3] ?? "#").join("");
        const place = `${Math.sign(i - s)}${x.length >= 4}${Math.min(3, x.filter(isVowel).length)}`;
        const env = `${id}/${around}/${place}`, result = ruleById(id).at(x, i, s) ?? p, before = seen.get(env);
        if (before !== undefined) { repeats++; expect(result).toBe(before); }
        seen.set(env, result);
      });
    }
    expect(repeats).toBeGreaterThan(1000);
  });
  test("leave regular correspondences between sisters", () => {
    for (const w of worlds) for (const t of daughters(w)) {
      const outcomes = new Map<string, Set<string>>();
      for (const c of inherited(t)) {
        const x = w.list[t.parent].words[c].phones, from = `${x.slice(0, 3).join("")}${x.length}${stressed(x, t.stress)}`;
        if (!isVowel(x[0]) && x.length > 3) outcomes.set(from, (outcomes.get(from) ?? new Set()).add(t.words[c].phones[0]));
      }
      for (const [, results] of outcomes) expect(results.size).toBe(1);
    }
  });
});

describe("names", () => {
  test("keep to their length limits", () => {
    for (const f of forms) {
      const n = [...textOf(f)].length, [min, max] = f.kind === "place" ? [4, 11] : [3, 12];
      if (n < min || n > max) throw new Error(`${textOf(f)} (${f.kind}) has ${n} letters`);
    }
  });
  test("can be pronounced", () => {
    for (const f of forms) {
      const { phones, text } = f.stages.at(-1)!, runs = consonantRuns(phones);
      const ok = phones.some(isVowel) && runs.at(0)!.length <= 3 && runs.at(-1)!.length <= 3 && runs.every((r) => r.length <= 4) && /^\p{Lu}[\p{Ll}']+$/u.test(text);
      if (!ok) throw new Error(`${text} /${phones.join("")}/ cannot be said`);
    }
  });
  test("avoid unfortunate words", () => {
    expect(forms.map(textOf).filter(isUnfit)).toEqual([]);
    expect(worlds.flatMap((w) => w.list.flatMap((t) => CONCEPTS.map((c) => t.words[c].text))).filter(isUnfit)).toEqual([]);
  });
  test("mostly differ from one another", () => {
    const [w] = worlds, r = new Rng("variety"), pairs = CONCEPTS.slice(0, 20).flatMap((a) => CONCEPTS.slice(40, 60).map((b) => [a, b]));
    for (const t of w.list.slice(0, 8)) expect(new Set(pairs.map((p) => w.placeName(t.id, p, r).text)).size).toBeGreaterThan(pairs.length * 0.85);
  });
  test("carry a gloss", () => {
    const [w] = worlds, r = new Rng("gloss"), gloss = (...c: Concept[]) => w.placeName(0, c, r).gloss;
    expect(gloss("ford", "wolf")).toBe("ford of the wolf");
    expect(gloss("wolf", "river")).toBe("river of the wolf");
    expect(gloss("new", "town")).toBe("new town");
    expect(gloss("harbour", "salt")).toBe("harbour of salt");
    expect(gloss("bridge", "old", "king")).toBe("old bridge of the king");
  });
});

describe("etymology", () => {
  test("stages chain from the first form to the last", () => {
    const [w] = worlds;
    for (const form of names(w, 400, "chain")) {
      const child = w.list.find((t) => t.parent === form.stages.at(-1)!.tongue);
      const late = w.adaptName(child ? w.evolveName(form, child.parent, child.id, -500).form : form, 3, -100).form, e = w.explain(late);
      expect(e.text).toBe(textOf(late));
      expect(e.parts.length).toBeGreaterThan(0);
      e.stages.forEach((stage, k) => {
        const before = e.stages[k - 1];
        if (!before) return;
        expect(stage.year).toBeGreaterThanOrEqual(before.year);
        expect([before.text, ...stage.steps.map((s) => s.to)].at(-1)).toBe(stage.text);
        stage.steps.forEach((s, i) => {
          expect(s.from).toBe(i ? stage.steps[i - 1].to : before.text);
          expect(s.note.length).toBeGreaterThan(5);
          expect(s.year).toBeGreaterThanOrEqual(before.year);
          expect(s.year).toBeLessThanOrEqual(stage.year);
        });
        if (stage.steps.length) expect(stage.steps.at(-1)!.ipa).toBe(stage.ipa);
      });
    }
  });
  test("refuses to evolve a name into an unrelated tongue", () => {
    const [w] = worlds, form = w.placeName(0, ["ford", "wolf"], new Rng("x")).form;
    expect(() => w.evolveName(form, 0, 1)).toThrow();
    expect(w.carryName(form, 1).form.stages.at(-1)!.how).toBe("adapted");
  });
  test("cognates cover the whole family and mark replaced words", () => {
    const [w] = worlds, all = w.cognates("river", 0);
    expect(all.length).toBe(w.list.filter((t) => w.lineage(t.id)[0] === 0).length);
    expect(all.find((c) => c.tongue === 0)!.cognate).toBe(true);
    expect(CONCEPTS.some((c) => w.list.some((t) => t.parent < 0 && w.cognates(c, t.id).some((x) => !x.cognate)))).toBe(true);
  });
  test("survives the trip from a worker", () => {
    const [w] = worlds, mine = names(w, 100, "clone").map((f) => w.carryName(f, 9).form);
    const sent = structuredClone({ tongues: w.list, mine }), there = Tongues.from(sent.tongues);
    expect(sent).toEqual({ tongues: w.list, mine });
    expect(sent.mine.map((f) => there.explain(f))).toEqual(mine.map((f) => w.explain(f)));
    expect(there.cognates("wolf", 9)).toEqual(w.cognates("wolf", 9));
  });
});

test("a line of twelve generations stays speakable", () => {
  const w = new Tongues(new Rng("long"));
  for (let k = 0; k < 13; k++) {
    let t = w.root(-6000, 0);
    const start = w.placeName(t.id, ["ford", "wolf"], new Rng("p")).form;
    for (let g = 1; g <= 12; g++) t = w.diverge(t.id, -6000 + g * 500, 0);
    const mean = CONCEPTS.reduce((n, c) => n + t.words[c].phones.length, 0) / CONCEPTS.length;
    expect(mean).toBeGreaterThan(2.4);
    expect([...w.evolveName(start, start.stages[0].tongue, t.id).text].length).toBeGreaterThan(3);
  }
});

test("sixty tongues and five thousand names take well under a second", () => {
  const start = performance.now();
  names(babel("speed"), 5000, "speed");
  expect(performance.now() - start).toBeLessThan(1000);
});
