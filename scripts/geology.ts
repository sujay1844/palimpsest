import { Chronicle } from "../src/core/causes";
import { Grid } from "../src/core/grid";
import { Rng } from "../src/core/rng";
import { simulateTectonics } from "../src/sim/tectonics";
import { carveTerrain, drain } from "../src/sim/terrain";
import { encodePng, hypsometric, paintMap } from "./png";

const seed = process.argv[2] ?? "palimpsest", rng = new Rng(seed), chronicle = new Chronicle();
const origin = chronicle.record({ kind: "origin", year: -4.5e9, title: "The planet forms", text: "", cell: -1, because: [] });
let t = performance.now();
const lap = (name: string) => { console.log(seed, name, `${(performance.now() - t).toFixed(0)}ms`); t = performance.now(); };

const coarse = new Grid(6), fine = new Grid(7);
lap("grids");
const tect = simulateTectonics(coarse, rng.fork("tectonics"), chronicle, origin);
lap("tectonics");
const { elevation } = carveTerrain(fine, tect, rng.fork("terrain"));
lap("terrain");
const { flowTo, filled, order } = drain(fine, elevation), area = new Float32Array(fine.count).fill(1);
for (let i = order.length - 1; i >= 0; i--) area[flowTo[order[i]!]!]! += area[order[i]!]!;
lap("drainage");

const W = 1600;
await Bun.write(`out/${seed}-terrain.png`, encodePng(W, W / 2, paintMap(fine, W, (c) =>
  elevation[c]! > 0 && filled[c]! > elevation[c]! + 5 ? [70, 130, 180]
    : elevation[c]! > 0 && area[c]! > 60 ? [58, 112, 170] : hypsometric(elevation[c]!), elevation)));

const S = 640, picks = [0, 16, 33, 50, 67, 83], sheet = new Uint8Array(S * 2 * (S / 2) * 3 * 3);
picks.forEach((f, i) => {
  const { elevation: e } = tect.frames[f]!, tile = paintMap(coarse, S, (c) => hypsometric(e[c]!), e);
  const ox = (i % 2) * S, oy = Math.floor(i / 2) * (S / 2);
  for (let y = 0; y < S / 2; y++) sheet.set(tile.subarray(y * S * 3, (y + 1) * S * 3), ((oy + y) * S * 2 + ox) * 3);
});
await Bun.write(`out/${seed}-drift.png`, encodePng(S * 2, (S / 2) * 3, sheet));

const land = elevation.filter((h) => h > 0).sort(), at = (q: number) => land[Math.floor(land.length * q)]!.toFixed(0);
const lakes = order.filter((c) => filled[c]! > elevation[c]! + 5).length;
const tally: Record<string, number> = {};
for (const c of chronicle.all) tally[c.kind] = (tally[c.kind] ?? 0) + 1;
console.log(seed, JSON.stringify({
  landPct: +(100 * land.length / fine.count).toFixed(1), median: at(0.5), p90: at(0.9), p99: at(0.99), max: at(0.99999),
  lakePct: +(100 * lakes / land.length).toFixed(2), longestBasin: Math.max(...area), plates: new Set(tect.plate).size, causes: tally }));
