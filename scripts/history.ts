import { FIRST_YEAR, turnOf } from "../src/sim/people";
import { growPlanet } from "../src/sim/planet";
import { peoplePlanet } from "../src/sim/world";
import { Tongues } from "../src/sim/tongues";
import type { NameForm } from "../src/sim/tongues";
import { encodePng, paintMap, type Rgb } from "./png";

const seed = process.argv[2] ?? "palimpsest", planet = growPlanet(seed), start = performance.now();
const h = peoplePlanet(planet).history, ms = Math.round(performance.now() - start);
const { grid, terrain: { elevation }, chronicle } = planet;

const hsl = (hue: number, s: number, l: number): Rgb => {
  const f = (n: number) => { const k = (n + hue / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
};
const W = 1000, years = [-4500, -3000, -1500, -500, -200, 0], sheet = new Uint8Array(W * 2 * (W / 2) * 3 * 3);
years.forEach((year, i) => {
  const turn = turnOf(year), owner = new Int32Array(grid.count).fill(-1), dist = new Float32Array(grid.count).fill(1e9), dots = new Set<number>();
  for (const s of h.settlements) {
    if (s.population[turn] === 0) continue;
    dots.add(s.cell);
    let ring = [s.cell]; owner[s.cell] = s.id; dist[s.cell] = 0;
    for (let d = 1; d <= 4; d++) ring = ring.flatMap((c) => [...grid.nbr.subarray(c * 6, c * 6 + grid.degree[c]!)]).filter((c) => {
      if (elevation[c]! <= 0 || dist[c]! <= d) return false;
      dist[c] = d; owner[c] = s.id; return true;
    });
  }
  const tile = paintMap(grid, W, (c) => {
    if (elevation[c]! <= 0) return [38, 58, 88];
    if (dots.has(c)) return [250, 246, 230];
    const s = owner[c]! >= 0 ? h.settlements[owner[c]!]! : null, p = s ? s.polity[turn]! : -1;
    return !s ? [92, 94, 88] : p < 0 ? [150, 146, 128] : hsl(h.polities[p]!.hue, 0.5, 0.52);
  }, elevation, 0.0003);
  for (let y = 0; y < W / 2; y++) sheet.set(tile.subarray(y * W * 3, (y + 1) * W * 3), ((Math.floor(i / 2) * (W / 2) + y) * W * 2 + (i % 2) * W) * 3);
});
await Bun.write(`out/${seed}-history.png`, encodePng(W * 2, (W / 2) * 3, sheet));

const row = (year: number) => {
  const t = turnOf(year), pops = h.settlements.map((s) => s.population[t]!).filter((p) => p > 0).sort((a, b) => b - a), sizes = new Map<number, number>();
  for (const s of h.settlements) if (s.population[t]! > 0 && s.polity[t]! >= 0) sizes.set(s.polity[t]!, (sizes.get(s.polity[t]!) ?? 0) + 1);
  return { year, towns: pops.length, people: pops.reduce((a, b) => a + b, 0), biggest: pops[0], p90: pops[Math.floor(pops.length / 10)], median: pops[pops.length >> 1], realms: sizes.size, largestRealm: Math.max(0, ...sizes.values()) };
};
console.log(seed, ms, "ms");
console.table(Array.from({ length: 7 }, (_, i) => row(FIRST_YEAR + i * 1000)));
const kinds: Record<string, number> = {};
for (const c of chronicle.all) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
console.log(JSON.stringify({ kinds, ruins: h.settlements.filter((s) => s.ended !== null).length, renamed: h.settlements.filter((s) => s.names.length > 2).length, faiths: h.faiths.length, peoples: h.peoples.length }));
const show = (title: string, id: number | undefined) => {
  if (id === undefined) return;
  console.log(`\nWHY: ${title}`);
  for (const c of chronicle.why(id)) console.log(`  ${c.year.toLocaleString()}  ${c.title} - ${c.text}`);
};
const biggest = h.settlements.reduce((a, b) => (b.population.at(-1)! > a.population.at(-1)! ? b : a));
show(`the biggest city, ${biggest.names.at(-1)!.text}`, biggest.cause);
for (const kind of ["war", "famine"]) show(`the last ${kind}`, chronicle.all.findLast((c) => c.kind === kind)?.id);

const old = h.settlements.filter((s) => s.ended === null && s.names.length > 3).sort((a, b) => b.population.at(-1)! - a.population.at(-1)!), tongues = Tongues.from(h.tongues);
console.log("\nTOWNS THAT CHANGED NAMES");
for (const s of old.slice(0, 14)) console.log(`  ${s.names.map((n) => `${n.text} (${n.year})`).join(" > ")}   "${s.names[0]!.gloss}"`);
const story = tongues.explain(old[0]!.names.at(-1)!.form as NameForm);
console.log("\nETYMOLOGY", JSON.stringify(story, null, 1).slice(0, 1800));
const now = h.settlements.filter((s) => s.ended === null).map((s) => s.names.at(-1)!.text);
console.log("\nduplicate living names:", now.length - new Set(now).size, "of", now.length, "| realms:", h.polities.filter((p) => p.ended === null).slice(0, 14).map((p) => p.name).join(", "));
console.log("rivers:", [...h.riverNames.values()].slice(0, 8).map((n) => `${n[0]!.text} "${n[0]!.gloss}"`).join(", "), "| ranges:", [...h.rangeNames.values()].slice(0, 6).map((n) => `${n[0]!.text} "${n[0]!.gloss}"`).join(", "));
