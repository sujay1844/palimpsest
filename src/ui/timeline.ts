import type { Cause } from "../core/causes";
import { FIRST_YEAR, LAST_YEAR, YEARS_PER_TURN } from "../sim/people";
import type { Atlas } from "./atlas";
import { ago, h } from "./dom";
import type { Layer, Store } from "./store";
import type { View } from "./view";

const LOUD: Partial<Record<Cause["kind"], number>> = { eruption: 9, plague: 8, faith: 8, people: 7, invention: 5, language: 3, monument: 2, polity: 2, famine: 2, drought: 1 };
const LAYERS: [Layer, string][] = [["realms", "Realms"], ["peoples", "Languages"], ["faiths", "Faiths"], ["none", "Land"]];

/** Share of the rail given to deep time, and how fast each age plays, in years a second. */
const DEEP_SHARE = 0.2, DEEP_PACE = 17e6, PACE = 100;
/** Lowest height, in metres, from which the drift of continents makes sense. */
const ORBIT = 1.2e6;

/** The scrubber along the bottom, with play, map layers and a running account of what is happening. */
export function timeline(atlas: Atlas, store: Store, view: View): HTMLElement {
  const { chronicle, history, tectonics: { frames } } = atlas.world, span = LAST_YEAR - FIRST_YEAR, dawn = frames[0]!.year, dusk = frames[frames.length - 1]!.year;
  /** The rail holds two scales: the drift of continents, then the time of people. */
  const shareOf = (year: number) => (year < FIRST_YEAR ? Math.min(1, (year - dawn) / (dusk - dawn)) * DEEP_SHARE : DEEP_SHARE + ((year - FIRST_YEAR) / span) * (1 - DEEP_SHARE));
  const yearAt = (share: number) => (share < DEEP_SHARE ? Math.round(dawn + (share / DEEP_SHARE) * (dusk - dawn)) : FIRST_YEAR + Math.round((((share - DEEP_SHARE) / (1 - DEEP_SHARE)) * span) / YEARS_PER_TURN) * YEARS_PER_TURN);
  const events = chronicle.all.filter((c) => c.year >= FIRST_YEAR).sort((a, b) => a.year - b.year);
  const firsts = new Set<string>(), headlines = events.filter((c) => {
    const topic = c.kind === "invention" ? c.title.split(",")[0]! : "";
    if (topic && firsts.has(topic)) return false;
    firsts.add(topic);
    return (LOUD[c.kind] ?? 0) >= 2;
  });
  const track = h("canvas.track"), when = h("output.when"), play = h("button.play", { title: "Play history (space)" }), feed = h("div.feed");
  const layers = h("div.layers", {}, ...LAYERS.map(([id, label]) => { const b = h("button", { onclick: () => store.set({ layer: id }) }, label); b.dataset.layer = id; return b; }));

  const hour = h("input", { type: "range", min: "0", max: "24", step: "0.1", oninput: () => store.set({ hour: Number(hour.value) }) });
  const season = h("input", { type: "range", min: "-0.25", max: "0.75", step: "0.01", oninput: () => store.set({ season: Number(season.value) }) });
  const dials = h("div.dials", {}, h("label", {}, "Hour", hour), h("label", {}, "Season", season));

  const draw = () => {
    const W = track.clientWidth, H = track.clientHeight, g = track.getContext("2d")!, x = (year: number) => shareOf(year) * W;
    track.width = W * devicePixelRatio; track.height = H * devicePixelRatio;
    g.scale(devicePixelRatio, devicePixelRatio);
    const totals = history.settlements.reduce((sum, s) => { s.population.forEach((p, i) => { sum[i]! += p; }); return sum; }, new Float64Array(span / YEARS_PER_TURN + 1)), peak = Math.max(...totals);
    g.beginPath(); g.moveTo(x(FIRST_YEAR), H);
    totals.forEach((p, i) => g.lineTo(x(FIRST_YEAR + i * YEARS_PER_TURN), H - Math.sqrt(p / peak) * (H - 10)));
    g.lineTo(W, H); g.fillStyle = "rgba(214,178,112,.22)"; g.fill();
    for (const c of headlines) if (LOUD[c.kind]! >= 5) { g.fillStyle = c.kind === "eruption" || c.kind === "plague" ? "rgba(224,96,60,.9)" : "rgba(235,222,190,.75)"; g.fillRect(x(c.year), 0, 1.5, 7); }
    const rock = g.createLinearGradient(0, 0, DEEP_SHARE * W, 0);
    rock.addColorStop(0, "rgba(196,84,40,.5)"); rock.addColorStop(1, "rgba(120,84,60,.18)");
    g.fillStyle = rock; g.fillRect(0, H - 14, DEEP_SHARE * W - 3, 14);
    for (const c of chronicle.all) if (c.year > dawn && c.year < -1e6) { g.fillStyle = "rgba(240,150,90,.5)"; g.fillRect(x(c.year), H - 14, 1, 14); }
  };
  const seek = (e: PointerEvent) => {
    const r = track.getBoundingClientRect(), share = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    store.set({ year: yearAt(share) });
  };
  track.onpointerdown = (e) => { track.setPointerCapture(e.pointerId); store.set({ playing: false }); seek(e); };
  track.onpointermove = (e) => { if (track.hasPointerCapture(e.pointerId)) seek(e); };
  const toggle = () => store.set(store.state.playing ? { playing: false } : { playing: true, year: store.state.year >= LAST_YEAR ? dawn : store.state.year });
  play.onclick = toggle;
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.target instanceof HTMLInputElement || (e.target instanceof HTMLButtonElement && e.target.matches(":focus-visible"))) return;
    e.preventDefault();
    if (!e.repeat) toggle();
  });
  addEventListener("resize", draw);

  const announce = (from: number, to: number) => {
    const fresh = headlines.filter((c) => c.year > from && c.year <= to).sort((a, b) => LOUD[b.kind]! - LOUD[a.kind]!).slice(0, 2);
    for (const c of fresh) {
      const item = h("button.news", { onclick: () => { store.set({ playing: false, selected: { kind: "cause", id: c.id } }); if (c.cell >= 0) void view.approach(atlas.position(c.cell), 60_000, 0, -1); } }, h("span", {}, ago(c.year)), c.title);
      feed.prepend(item);
      setTimeout(() => item.remove(), 9000);
    }
    while (feed.childElementCount > 5) feed.lastChild!.remove();
  };

  const head = h("div.head"), rail = h("div.rail", {}, track, head);
  let clock = 0;
  view.onFrame((dt) => {
    const { playing, year } = store.state;
    if (!playing) return;
    if (year < FIRST_YEAR) return store.set({ year: year + DEEP_PACE * dt < dusk ? year + DEEP_PACE * dt : FIRST_YEAR });
    clock += dt;
    if (clock < YEARS_PER_TURN / PACE) return;
    clock = 0;
    const next = Math.min(LAST_YEAR, year + YEARS_PER_TURN);
    store.set({ year: next, playing: next < LAST_YEAR });
  });
  store.subscribe((now, before) => {
    when.textContent = ago(now.year);
    if (now.hour !== before.hour || now === before) hour.value = String(now.hour);
    if (now.season !== before.season || now === before) { season.value = String(now.season); view.setSeason(now.season); }
    head.style.left = `${shareOf(now.year) * 100}%`;
    if (now.year < FIRST_YEAR && before.year >= FIRST_YEAR && view.altitude < ORBIT) void view.flyTo(atlas.landward(), ORBIT * 1.5, 0, -Math.PI / 2);
    play.textContent = now.playing ? "❚❚" : "▶";
    for (const b of layers.children) b.classList.toggle("on", (b as HTMLElement).dataset.layer === now.layer);
    if (now.playing && now.year > before.year) announce(before.year, now.year);
    if (now.layer !== before.layer || now.year !== before.year || now === before) view.setOverlay(now.year < FIRST_YEAR ? null : atlas.colours(now.layer, now.year), 0.55);
  });
  requestAnimationFrame(draw);
  return h("footer.timeline", {}, feed, h("div.bar", {}, play, when, rail, dials, layers));
}
