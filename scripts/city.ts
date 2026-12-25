import { planTown, type Site } from "../src/city/plan";
import { sampleTown } from "../test/sample-town";
import { encodePng, type Rgb } from "./png";

const S = 1000, river: Site = { wet: (x, y) => Math.abs(y - 160 - 60 * Math.sin(x / 260)) < 26, slope: () => 0.05 };
const tint: Record<string, Rgb> = { hut: [185, 162, 124], house: [181, 103, 74], tenement: [140, 74, 56], hall: [217, 180, 91], warehouse: [110, 92, 78] };
const sheet = new Uint8Array(S * 2 * S * 3);

[[3000, 420], [60_000, 1300]].forEach(([size, view], panel) => {
  const start = performance.now(), plan = planTown(sampleTown(size!, size), [0.3, 2.2, 4.1, 5.3], river, "preview"), scale = S / (2 * view!);
  console.log(size, `${(performance.now() - start).toFixed(0)}ms`, JSON.stringify({
    radius: Math.round(plan.radius), streets: plan.streets.length, buildings: plan.buildings.length, bridges: plan.bridges.length, walls: plan.walls.length, monuments: plan.monuments.length }));
  const dot = (px: number, py: number, rgb: Rgb) => { if (px >= 0 && py >= 0 && px < S && py < S) sheet.set(rgb, (py * S * 2 + panel * S + px) * 3); };
  /** Fills a turned rectangle, given its centre, angle and size in metres. */
  const box = (x: number, y: number, angle: number, w: number, d: number, rgb: Rgb) => {
    const cx = S / 2 + x * scale, cy = S / 2 - y * scale, r = Math.ceil((Math.hypot(w, d) / 2) * scale) + 1, c = Math.cos(angle), s = Math.sin(angle);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.abs(i * c - j * s) <= (w / 2) * scale && Math.abs(i * s + j * c) <= (d / 2) * scale) dot(Math.round(cx + i), Math.round(cy + j), rgb);
    }
  };
  const path = (points: [number, number][], width: number, rgb: Rgb, closed = false) => points.forEach(([x, y], i) => {
    if (i === 0 && !closed) return;
    const [px, py] = points[(i + points.length - 1) % points.length]!;
    box((x + px) / 2, (y + py) / 2, Math.atan2(y - py, x - px), Math.hypot(x - px, y - py) + width / 2, width, rgb);
  });
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) dot(px, py, river.wet((px - S / 2) / scale, (S / 2 - py) / scale) ? [77, 127, 158] : [143, 154, 104]);
  for (const s of plan.streets) path(s.points, s.width, [216, 203, 166]);
  for (const b of plan.buildings) box(b.x, b.y, b.angle, b.width, b.depth, tint[b.kind]!.map((v) => v * (0.8 + 0.35 * b.shade)) as unknown as Rgb);
  for (const b of plan.bridges) path([b.from, b.to], b.width + 2, [236, 226, 200]);
  for (const w of plan.walls) path(w.points, Math.max(5, 2 / scale), [60, 54, 50], true);
  for (const m of plan.monuments) box(m.x, m.y, m.angle, m.size, m.size, [248, 240, 216]);
});
await Bun.write("out/city.png", encodePng(S * 2, S, sheet));
