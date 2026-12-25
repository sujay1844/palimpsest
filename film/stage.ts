import type { Vec3 } from "../src/ui/view";
import { Atlas } from "../src/ui/atlas";
import { ago, h } from "../src/ui/dom";
import { FIRST_YEAR, peopleIn, type World } from "../src/sim/people";
import type { Store } from "../src/ui/store";
import type { View } from "../src/render";

/** Every cut falls on a bar of the score. */
export const BAR = 10 / 3;
const DOWN = -Math.PI / 2;

interface Line { from: number; to: number; text: string; side?: "right" | "left" | "raised" }
interface Shot { bars: number; seed?: string; setup(): void | Promise<void>; frame(t: number, dt: number): void; lines?: Line[] }

const { __world: world, __store: store, __towns: towns, __view: stage } = window as unknown as {
  __world: World; __store: Store; __towns: { look(): void; busy: boolean };
  __view: { view: View; rig: any; terrain: { idle: boolean }; plants: { idle: boolean }; uniforms: View["uniforms"]; pause(): void; frame(dt: number): void; settle(ms: number): Promise<boolean> };
};
const { view } = stage, atlas = new Atlas(world), { settlements } = world.history;

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ease = (t: number) => { const x = clamp(t); return x * x * x * (x * (x * 6 - 15) + 10); };
const soft = (t: number) => { const x = clamp(t); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const zoom = (a: number, b: number, t: number) => Math.exp(mix(Math.log(a), Math.log(b), t));
/** Share of the way from a to b, held at the ends. */
const over = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

const style = h("style");
style.textContent = `
.film { position: fixed; inset: 0; z-index: 50; pointer-events: none; font-family: var(--serif); color: #fff8e6; }
.film .black { position: absolute; inset: 0; background: #000; }
.film .shade { position: absolute; inset: 0; background: linear-gradient(transparent 62%, rgba(6, 5, 4, .55)); }
.film .words { position: absolute; left: 56px; bottom: 50px; max-width: 760px; text-shadow: 0 0 2px rgba(0,0,0,.7), 0 1px 14px rgba(0,0,0,.75); }
.film .words[data-side=right] { left: auto; right: 48px; bottom: 300px; width: 270px; }
.film .words[data-side=raised] { bottom: 124px; max-width: 700px; }
.film .when { font: italic 21px/1.3 var(--serif); color: #e6c88d; font-variant-numeric: tabular-nums; min-height: 0; }
.film .line { font-size: 35px; line-height: 1.2; letter-spacing: -.003em; text-wrap: balance; }
.film .centre { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; text-align: center; text-shadow: 0 1px 24px rgba(0,0,0,.8); }
.film .typed { font-size: 62px; line-height: 1.2; } .film .typed i { display: inline-block; width: 2px; height: 54px; margin-left: 5px; vertical-align: -8px; background: #d6b270; }
.film .small { margin-top: 14px; font-size: 24px; color: #d9cfb8; }
.film .hand { position: absolute; width: 26px; height: 26px; margin: -2px 0 0 -4px; }
.film .ring { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; border: 2px solid #d6b270; border-radius: 50%; }
.film .centre.high { place-content: start center; padding-top: 170px; }
.tour { display: none; } #ui.off { visibility: hidden; } #ui.off * { visibility: hidden !important; }`;
document.head.append(style);
const black = h("div.black"), shade = h("div.shade"), when = h("div.when"), line = h("div.line"), words = h("div.words", {}, when, line), centre = h("div.centre"), ring = h("div.ring"), hand = h("div.hand");
hand.innerHTML = `<svg viewBox="0 0 26 26"><path d="M4 2v18l5-4.6 3.4 7.4 3.4-1.6-3.3-7.2h6.9z" fill="#fff" stroke="#12100d" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
document.body.append(h("div.film", {}, shade, black, words, centre, ring, hand));
const ui = document.querySelector<HTMLElement>("#ui")!, panel = () => document.querySelector<HTMLElement>(".inspector")!;
const show = (el: HTMLElement, opacity: number) => { el.style.opacity = String(opacity); el.style.visibility = opacity > 0 ? "visible" : "hidden"; };
const interfaceOn = (on: boolean) => ui.classList.toggle("off", !on);

/** Points the camera at a place, with the sun at a chosen local hour. */
function look(p: Vec3, distance: number, heading: number, pitch: number, hour: number): void {
  view.hover(p, distance, heading, pitch);
  daylight(hour);
}
function daylight(hour: number): void { store.set({ hour }); view.setLocalTime(hour); }
const calendar = (year: number) => { const y = year < FIRST_YEAR ? year : Math.floor(year / 10) * 10; if (y !== store.state.year) store.set({ year: y }); };
const clean = (year = 0) => { interfaceOn(false); store.set({ year, layer: "none", selected: null, playing: false }); };

/** A pointer that glides from place to place and marks its clicks. */
function point(t: number, path: { at: number; x: number; y: number; click?: () => void }[]): void {
  const next = path.findIndex((p) => p.at > t), to = path[next < 0 ? path.length - 1 : next]!, from = path[Math.max(0, (next < 0 ? path.length : next) - 1)]!;
  const s = next < 0 ? 1 : ease(1 - (to.at - t) / Math.min(1.1, to.at - from.at || 1)), x = mix(from.x, to.x, s), y = mix(from.y, to.y, s);
  show(hand, over(t, path[0]!.at, path[0]!.at + 0.3));
  hand.style.left = `${x}px`; hand.style.top = `${y}px`;
  const last = [...path].reverse().find((p) => p.click && p.at <= t), since = last ? t - last.at : 9;
  show(ring, since < 0.5 ? 1 - since / 0.5 : 0);
  if (last) { ring.style.left = `${last.x}px`; ring.style.top = `${last.y}px`; ring.style.transform = `scale(${0.3 + since * 2})`; }
  for (const p of path) if (p.click && p.at <= t && !done.has(p.at)) { done.add(p.at); note("click", t); p.click(); }
}
const done = new Set<number>(), notes: { kind: string; at: number; what?: string }[] = [];
const note = (kind: string, at: number, what?: string) => { notes.push({ kind, at, what }); };
const press = (x: number, y: number) => {
  const target = document.querySelector("#planet")!;
  for (const type of ["pointerdown", "pointerup"]) target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true }));
};

const typed = (t: number, start: number, word: string) => {
  const n = Math.max(0, Math.min(word.length, Math.floor((t - start) / 0.105)));
  if (n !== letters) { if (n > letters) note("key", t); letters = n; }
  const caret = h("i");
  caret.style.opacity = t < start || n === word.length ? String(Math.floor(t * 2.2) % 2) : "1";
  return h("div.typed", {}, word.slice(0, n), caret);
};
let letters = 0;

const hero = [...settlements].filter((t) => t.ended === null).find((t) => t.names[t.names.length - 1]!.text === "Kechrau")!;
const lost = settlements.find((t) => t.ended !== null && t.names[t.names.length - 1]!.text === "Elei" && Math.max(...t.population) > 30_000)!;
const dawn = world.tectonics.frames[0]!.year, land = atlas.landward();
const turned = (p: Vec3, east: number): Vec3 => [p[0] * Math.cos(east) + p[2] * Math.sin(east), p[1], p[2] * Math.cos(east) - p[0] * Math.sin(east)];
const biggest = () => [...settlements].filter((t) => t.ended === null).sort((a, b) => peopleIn(b, 0) - peopleIn(a, 0));

const LOUD = ["eruption", "plague", "faith", "people", "invention"];
let headlines: { year: number; at: number; title: string }[] = [];
let flights = 0;

/** Another seed's world, named by the word it grew from. */
const other = (seed: string, pose: (t: number) => void, layer: "none" | "realms" = "none"): Shot => ({
  bars: 1, seed,
  setup() { clean(); store.set({ layer }); pose(0); },
  frame(t) { pose(t); centre.replaceChildren(typed(t, 0.15, seed)); show(centre, 1); },
});

const HISTORY = 5 * BAR, GROWTH = 3 * BAR;
export const shots: Record<string, Shot> = {
  seed: {
    bars: 5,
    lines: [{ from: 6.9, to: 10.4, text: "It grows a planet, and the continents drift." }, { from: 10.9, to: 15.6, text: "Mountains rise where they meet." }],
    setup() { clean(dawn); view.jump({ at: turned(land, -0.5), altitude: 2.7e6, heading: 0, pitch: DOWN }); },
    frame(t) {
      const run = over(t, 5.2, 15.4), year = run < 1 ? mix(dawn, -1.2e6, run) : FIRST_YEAR;
      calendar(year);
      view.jump({ at: turned(land, mix(-0.75, -0.05, soft(t / (5 * BAR)))), altitude: zoom(3.4e6, 2.15e6, ease(t / 15)), heading: 0, pitch: DOWN });
      daylight(mix(8.6, 10.5, t / 16));
      show(black, 1 - soft(over(t, 4.6, 6.6)));
      centre.replaceChildren(typed(t, 1.5, "palimpsest"), h("div.small", {}, "Type any word."));
      show(centre, soft(over(t, 0.3, 0.9)) * (1 - soft(over(t, 4.3, 5.2))));
      when.textContent = run < 1 ? ago(year) : "6,000 years ago";
    },
  },
  history: {
    bars: 5,
    lines: [{ from: 0.7, to: 5.4, text: "Then people come.", side: "right" }, { from: 6, to: 10.8, text: "6,000 years of realms, wars, plagues and faiths.", side: "right" }, { from: 11.4, to: 16.1, text: "None of it is scripted.", side: "right" }],
    setup() {
      interfaceOn(true);
      store.set({ year: FIRST_YEAR, layer: "realms", selected: null, playing: false });
      const free: Record<string, number> = {};
      let last = -1;
      headlines = world.chronicle.all.filter((c) => LOUD.includes(c.kind) && c.year > FIRST_YEAR).sort((a, b) => a.year - b.year || LOUD.indexOf(a.kind) - LOUD.indexOf(b.kind)).flatMap((c) => {
        const at = 0.8 + ((c.year - FIRST_YEAR) / -FIRST_YEAR) * (HISTORY - 2);
        if (at < last + 0.8 || (free[c.kind] ?? 0) > at) return [];
        last = at; free[c.kind] = at + 2;
        return [{ year: c.year, at, title: c.title }];
      });
      view.jump({ at: turned(land, -0.05), altitude: 2.15e6, heading: 0, pitch: DOWN });
    },
    frame(t) {
      const year = Math.floor(mix(FIRST_YEAR, 0, over(t, 0.8, HISTORY - 1.2)) / 10) * 10, before = store.state.year;
      const news = headlines.find((c) => c.year > before && c.year <= year);
      if (news) note("news", t, news.title);
      if (year !== before) {
        store.set({ year, playing: news !== undefined });
        // The clock is mine to run, so the timeline must not run it too.
        store.state = { ...store.state, playing: false };
      }
      view.jump({ at: turned(land, mix(-0.05, -0.42, soft(t / HISTORY))), altitude: 2.15e6, heading: 0, pitch: DOWN });
      daylight(10.5);
      document.querySelector(".play")!.textContent = year < 0 ? "❚❚" : "▶";
    },
  },
  dive: {
    bars: 4,
    lines: [{ from: 1.0, to: 5.6, text: "Fly down to any of it." }, { from: 9.6, to: 13, text: "Kechrau. 124,022 people live here." }],
    setup() { clean(); },
    frame(t) {
      const s = ease(over(t, 0, 12.6)), distance = zoom(2.5e6, 900, s);
      const tilt = ease(over(Math.log(distance), Math.log(150_000), Math.log(1100)));
      look(hero.site, distance, mix(-0.5, 0.62, soft(t / 13)) + t * 0.012, mix(DOWN, -0.36, tilt), mix(9.4, 8.2, s));
    },
  },
  growth: {
    bars: 3,
    lines: [{ from: 0.4, to: 4.6, text: "It began where a river met the sea and every cargo had to change boats." }, { from: 5.2, to: 9.6, text: "Its name changes as the languages do." }],
    setup() { clean(hero.founded); },
    frame(t) {
      const year = mix(hero.founded, 0, soft(over(t, 1, GROWTH - 0.8)));
      calendar(year);
      stage.uniforms.uYear.value = year;
      look(hero.site, mix(900, 1500, soft(t / GROWTH)), 0.78 + t * 0.03, mix(-0.36, -0.42, t / GROWTH), mix(8.2, 11, t / GROWTH));
      const now = Math.min(0, Math.round(year / 10) * 10);
      when.textContent = `${atlas.name(hero, now)}, ${ago(now)}`;
    },
  },
  why: {
    bars: 7,
    lines: [{ from: 0.4, to: 4.3, text: "Click it, and ask why it is there.", side: "raised" }, { from: 5.4, to: 11.6, text: "Each reason rests on an older one.", side: "raised" }, { from: 17.6, to: 23, text: "The river runs from mountains that two continents pushed up.", side: "raised" }],
    setup() { interfaceOn(true); store.set({ year: 0, layer: "none", selected: null }); },
    frame(t) {
      const el = panel(), layers = [...el.querySelectorAll<HTMLElement>(".layer")], target = layers.find((l) => l.textContent!.includes("Two continents"));
      if (flights === 0) look(hero.site, 1500, 1.08 + t * 0.016, -0.42, 11);
      const bottom = el.scrollHeight - el.clientHeight, reasons = el.querySelector<HTMLElement>(".why")?.offsetTop ?? 0;
      if (t > 3 && t < 14) el.scrollTop = t < 7.2 ? mix(0, Math.min(bottom, reasons - 20), ease(over(t, 4, 6.4))) : mix(Math.min(bottom, reasons - 20), bottom, soft(over(t, 7.2, 12.2)));
      const box = target?.getBoundingClientRect(), row = box ? { x: box.x + 130, y: box.y + 34 } : { x: 1090, y: 400 };
      point(t, [{ at: 0.6, x: 820, y: 560 }, { at: 2.2, x: 640, y: 372, click: () => press(640, 372) }, { at: 12.6, x: 1000, y: 330 }, { at: 14, ...row, click: () => target!.click() }]);
      if (t >= 14 && flights === 0) { flights++; stage.rig.flight.seconds = 5.6; }
      if (flights > 0) store.set({ hour: 10 });
      if (t > 19) calendar(mix(-168e6, -128e6, soft(over(t, 19.2, 24))));
    },
  },
  lost: {
    bars: 3,
    lines: [{ from: 0.6, to: 5.4, text: "Some places are gone. Elei once had 36,825 people." }, { from: 6, to: 9.8, text: "Tsachen burned it and forbade anyone to build there again." }],
    setup() { clean(-160); },
    frame(t) {
      const year = mix(-160, 0, over(t, 1.2, 9));
      calendar(year);
      stage.uniforms.uYear.value = year;
      look(lost.site, mix(1100, 760, soft(t / 10)), 1.2 + t * 0.03, -0.4, mix(16, 17.2, t / 10));
      when.textContent = year > -5 ? "today" : ago(Math.floor(year / 10) * 10);
    },
  },
  night: {
    bars: 3,
    lines: [{ from: 1.2, to: 5.4, text: "Evening in Kechrau." }],
    setup() { clean(); },
    frame(t) { look(hero.site, mix(440, 360, t / 10), -1.5 + t * 0.022, -0.2, mix(17.3, 19.3, over(t, 0, 10))); },
  },
  out: {
    bars: 4,
    lines: [{ from: 6.4, to: 12.2, text: "2,649 towns are lit tonight, and every one can tell you why." }],
    setup() { clean(); },
    frame(t) {
      const s = ease(over(t, 0, 11)), distance = zoom(360, 2.4e6, s), tilt = ease(over(Math.log(distance), Math.log(1500), Math.log(300_000)));
      look(hero.site, distance, mix(-1.28 + t * 0.022, 0, ease(over(t, 1, 10))), mix(-0.2, DOWN, tilt), mix(19.3, 22.6, s));
    },
  },
  midwinter: other("midwinter", (t) => { view.jump({ at: turned(land, mix(-0.15, 0.1, t / BAR)), altitude: 1.9e6, heading: 0, pitch: DOWN }); daylight(9.5); }),
  tennica: other("tennica", (t) => look(biggest()[1]!.site, mix(1500, 1250, t / BAR), 0.5 + t * 0.05, -0.36, 17)),
  hollyking: other("hollyking", (t) => { view.jump({ at: turned(land, mix(0.1, -0.15, t / BAR)), altitude: 1.9e6, heading: 0, pitch: DOWN }); daylight(14); }, "realms"),
  title: {
    bars: 3,
    setup() { clean(); },
    frame(t) {
      view.jump({ at: turned(hero.site, -0.15 + t * 0.006), altitude: 7e5, heading: Math.PI / 2, pitch: -0.8 });
      daylight(mix(1.15, 2.45, t / 10));
      centre.classList.add("high");
      show(centre, soft(over(t, 1.4, 3)) * (1 - soft(over(t, 9, 9.8))));
      centre.replaceChildren(h("div.typed", {}, "Palimpsest"), h("div.small", {}, "Everything you saw grew from four words. No images, models or data files."));
      show(black, soft(over(t, 8.2, 9.8)));
    },
  },
};

let shot: Shot, t = 0, virtual = 0, waits = 0;
const later: { at: number; act: () => void }[] = [], real = performance.now.bind(performance), sleep = (ms: number) => new Promise((r) => patient(r, ms)), patient = window.setTimeout.bind(window);

/** Draws until the land, plants and towns in view are all there, so that nothing pops in on film. */
async function gather(): Promise<void> {
  const until = real() + 15_000;
  if (view.altitude < 40_000) towns.look();
  while (!(stage.terrain.idle && stage.plants.idle && !towns.busy) && real() < until) { await sleep(12); stage.frame(0); waits++; }
  if (real() >= until) console.warn("late", t);
}
function dress(): void {
  const said = shot.lines?.find((l) => t >= l.from && t < l.to), share = said ? soft(over(t, said.from, said.from + 0.7)) * (1 - soft(over(t, said.to - 0.5, said.to))) : 0;
  if (said) { line.textContent = said.text; words.dataset.side = said.side ?? "left"; }
  show(line, share);
  show(words, 1);
  show(when, when.textContent ? soft(over(t, 0.2, 0.9)) * (shot === shots.seed ? soft(over(t, 5.6, 6.6)) : 1) : 0);
  show(shade, said?.side === "right" || said?.side === "raised" ? 0 : Math.max(share, when.textContent ? 0.8 : 0) * (shot === shots.seed ? soft(over(t, 5.6, 6.6)) : 1));
}
/** Takes the interface's own animations off the wall clock and onto the film's. */
const held = new WeakSet<Animation>();
function hold(): void {
  for (const a of document.getAnimations()) if (!held.has(a)) { held.add(a); a.pause(); a.currentTime = 0; }
}
function animate(dt: number): void {
  hold();
  for (const a of document.getAnimations()) {
    if (a.playState !== "paused") continue;
    const now = Number(a.currentTime) + dt * 1000;
    if (now >= Number(a.effect!.getComputedTiming().endTime)) a.finish(); else a.currentTime = now;
  }
}

export async function begin(name: string): Promise<void> {
  shot = shots[name]!;
  stage.pause();
  for (const el of [black, shade, centre, ring, hand, words]) show(el, 0);
  await shot.setup();
  shot.frame(0, 0);
  dress();
  stage.frame(0);
  await gather();
  await stage.settle(20_000);
  for (let k = 0; k < 30; k++) stage.frame(1 / 30);
  virtual = real();
  performance.now = () => virtual;
  window.setTimeout = ((act: () => void, ms = 0, ...rest: unknown[]) => (ms < 1000 ? patient(act, ms, ...rest) : later.push({ at: virtual + ms, act }))) as typeof setTimeout;
}

export async function step(dt: number): Promise<void> {
  t += dt;
  virtual += dt * 1000;
  for (const l of later.splice(0).filter((l) => l.at > virtual || void l.act())) later.push(l);
  shot.frame(t, dt);
  hold();
  // Towns take note of the year before the frame is drawn, so that woods return in the same frame a town is lost.
  if (view.altitude < 40_000) towns.look();
  stage.frame(dt);
  await gather();
  dress();
  animate(dt);
}
export const heard = () => notes;
export const waited = () => waits;
