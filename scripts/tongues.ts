import { Rng } from "../src/core/rng";
import { CONCEPTS, type Concept } from "../src/sim/people";
import { Tongues } from "../src/sim/tongues";

const seed = process.argv[2] ?? "palimpsest", tongues = new Tongues(new Rng(seed)), rng = new Rng(`${seed}/demo`);
const row = (cells: string[], width = 13) => cells.map((c) => c.padEnd(width)).join("");
const title = (t: string) => console.log(`\n=== ${t} ===`);

title("Four root languages");
const roots = Array.from({ length: 4 }, () => tongues.root(-6000, 0));
const samples: Concept[] = ["river", "ford", "sea", "hill", "mountain", "wolf", "king", "god", "sun", "winter", "horse", "town", "new", "holy", "white", "victory"];
console.log(row(["", ...roots.map((r) => r.name)]));
for (const c of samples) console.log(row([c, ...roots.map((r) => tongues.word(r.id, c).toLowerCase())]));
for (const r of roots) {
  console.log(`\n${r.name} (${r.self.gloss}), ${r.headFirst ? "head first" : "head last"}, stress ${r.stress}`);
  console.log("  rulers   ", Array.from({ length: 6 }, () => tongues.personName(r.id, rng).text).join(", "));
  console.log("  gods     ", Array.from({ length: 4 }, () => { const n = tongues.godName(r.id, rng); return `${n.text} (${n.gloss})`; }).join(", "));
  console.log("  peoples  ", Array.from({ length: 4 }, () => { const n = tongues.peopleName(r.id, rng); return `${n.text} (${n.gloss})`; }).join(", "));
  console.log("  rivers   ", Array.from({ length: 4 }, () => { const n = tongues.riverName(r.id, rng); return `${n.text} (${n.gloss})`; }).join(", "));
  console.log("  ranges   ", Array.from({ length: 4 }, () => { const n = tongues.rangeName(r.id, rng); return `${n.text} (${n.gloss})`; }).join(", "));
  console.log("  realms   ", Array.from({ length: 4 }, () => { const n = tongues.polityName(r.id, tongues.peopleName(r.id, rng).form, rng); return `${n.text} (${n.gloss})`; }).join(", "));
}

title(`A family over three generations, from ${roots[0].name}`);
const [a, b] = [tongues.diverge(0, -4800, 0), tongues.diverge(0, -4700, 0, 1)];
const grand = [tongues.diverge(a.id, -3400, 0), tongues.diverge(a.id, -3300, 0), tongues.diverge(b.id, -3500, 0), tongues.diverge(b.id, -3200, 0)];
const family = [roots[0], a, grand[0], grand[1], b, grand[2], grand[3]];
for (const t of family.slice(1)) console.log(`${t.name} < ${tongues.list[t.parent].name}: ${tongues.soundLaws(t.id).map((l) => l.note).join("; ")}`);
console.log(`\n${row(["", ...family.map((t) => t.name)])}`);
for (const c of CONCEPTS.slice(0, 40)) {
  const found = new Map(tongues.cognates(c, 0).map((x) => [x.tongue, x]));
  console.log(row([c, ...family.map((t) => { const x = found.get(t.id)!; return x.text.toLowerCase() + (x.cognate ? "" : ` (${x.origin.how.slice(0, 4)})`); })]));
}

title("Thirty places over 3000 years");
const lines = roots.map((r) => {
  const one = tongues.diverge(r.id, -4000, 0), two = tongues.diverge(one.id, -3000, 0);
  return [r.id, one.id, two.id];
});
const heads: Concept[] = ["ford", "hill", "town", "harbour", "fort", "river", "bridge", "valley", "temple", "island", "mouth", "market"];
const modifiers: Concept[] = ["wolf", "new", "old", "king", "salt", "white", "eagle", "holy", "north", "river", "gold", "god", "storm", "bull", "red", "horse"];
const places = Array.from({ length: 30 }, (_, i) => {
  const line = lines[i % 4], concepts = rng.chance(0.8) ? [rng.pick(heads), rng.pick(modifiers)] : [rng.pick([...heads, ...modifiers])];
  const name = tongues.placeName(line[0], concepts, rng, -6000 + rng.int(500)), mid = tongues.evolveName(name.form, line[0], line[1], -4000);
  return { name, mid, late: tongues.evolveName(mid.form, line[1], line[2], -3000), taken: tongues.adaptName(mid.form, lines[(i + 1) % 4][1], -3500) };
});
console.log(row(["-6000", "-4000", "-3000", "or, conquered", "meaning"], 15));
for (const p of places) console.log(row([p.name.text, p.mid.text, p.late.text, p.taken.text, p.name.gloss], 15));

title("One etymology in full");
const explained = places.map((p) => tongues.explain(p.late.form)), changes = (e: (typeof explained)[number]) => e.stages.flatMap((s) => s.steps).length;
const richest = explained.reduce((a, b) => changes(b) > changes(a) ? b : a);
console.log(`${richest.text}, "${richest.gloss}": ${richest.parts.map((p) => `${p.text} ${p.meaning}`).join(" + ")}`);
for (const s of richest.stages) {
  console.log(`${String(s.year).padStart(6)}  ${s.text} /${s.ipa}/  ${s.how} in ${s.tongueName}`);
  for (const x of s.steps) console.log(`${String(x.year).padStart(12)}  ${x.from} > ${x.to} /${x.ipa}/  ${x.note}`);
}
