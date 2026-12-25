import { BIOMES } from "../src/sim/climate";
import { growPlanet } from "../src/sim/planet";
import { encodePng, paintMap, ramp, type Rgb } from "./png";

const seed = process.argv[2] ?? "palimpsest", start = performance.now();
let last = start, stage = "";
const laps: Record<string, number> = {};
const w = growPlanet(seed, (name) => {
  const now = performance.now();
  if (stage) laps[stage] = Math.round(now - last);
  stage = name; last = now;
});
const { grid, terrain: { elevation }, climate, water } = w, W = 1400;

const palette: Rgb[] = [
  [28, 62, 112], [236, 242, 247], [158, 164, 146], [74, 104, 82], [96, 140, 76], [52, 116, 88], [178, 178, 104], [158, 152, 84],
  [222, 194, 140], [188, 174, 150], [186, 170, 82], [94, 142, 58], [34, 94, 48], [150, 142, 134]];
const wetness = ramp([[0, [214, 186, 134]], [250, [220, 208, 150]], [700, [150, 190, 120]], [1500, [60, 140, 130]], [3000, [26, 70, 130]]]);
const biomes = paintMap(grid, W, (c) => water.lake[c]! > 0 ? [62, 118, 172] : water.riverAt[c]! >= 0 ? [50, 104, 164] : palette[climate.biome[c]!]!, elevation);
const rain = paintMap(grid, W, (c) => elevation[c]! > 0 ? wetness(climate.rain[c]!) : [40, 52, 72], elevation);
const both = new Uint8Array(biomes.length * 2);
both.set(biomes); both.set(rain, biomes.length);
await Bun.write(`out/${seed}-climate.png`, encodePng(W, W, both));

const land = [...grid.degree.keys()].filter((c) => elevation[c]! > 0), share: Record<string, number> = {};
for (const c of land) { const b = BIOMES[climate.biome[c]!]!; share[b] = (share[b] ?? 0) + 100 / land.length; }
for (const b in share) share[b] = +share[b]!.toFixed(1);
const rains = land.map((c) => climate.rain[c]!).sort((a, b) => a - b), top = [...water.rivers].sort((a, b) => b.discharge - a.discharge).slice(0, 5);
console.log(JSON.stringify({
  seed, ms: Math.round(performance.now() - start), laps, share, rivers: water.rivers.length, lakes: water.lake.filter((d) => d > 0).length,
  rainP10P50P90: [0.1, 0.5, 0.9].map((q) => Math.round(rains[Math.floor(q * rains.length)]!)),
  top: top.map((r) => `${Math.round(r.discharge)}m3/s x${r.cells.length}`), farmable: +(100 * land.filter((c) => climate.fertility[c]! > 0.4).length / land.length).toFixed(1),
}));
