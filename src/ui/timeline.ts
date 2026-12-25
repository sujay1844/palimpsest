import type { Cause } from "../core/causes";
import { FIRST_YEAR, LAST_YEAR, YEARS_PER_TURN } from "../sim/people";
import type { Atlas } from "./atlas";
import { ago, h } from "./dom";
import type { Layer, Store } from "./store";
import type { View } from "./view";

const LOUD: Partial<Record<Cause["kind"], number>> = { eruption: 9, plague: 8, faith: 8, people: 7, invention: 5, language: 3, monument: 2, polity: 2, famine: 2, drought: 1 };
const LAYERS: [Layer, string][] = [["realms", "Realms"], ["peoples", "Languages"], ["faiths", "Faiths"], ["none", "Land"]];

/** The scrubber along the bottom, with play, map layers and a running account of what is happening. */
export function timeline(atlas: Atlas, store: Store, view: View): HTMLElement {
  const { chronicle, history } = atlas.world, span = LAST_YEAR - FIRST_YEAR;
  const events = chronicle.all.filter((c) => c.year >= FIRST_YEAR).sort((a, b) => a.year - b.year);
  const firsts = new Set<string>(), headlines = events.filter((c) => {
    const topic = c.kind === "invention" ? c.title.split(",")[0]! : "";
    if (topic && firsts.has(topic)) return false;
    firsts.add(topic);
    return (LOUD[c.kind] ?? 0) >= 2;
  });
  const track = h("canvas.track"), when = h("output.when"), play = h("button.play", { title: "Play history (space)" }), feed = h("div.feed");
  const layers = h("div.layers", {}, ...LAYERS.map(([id, label]) => { const b = h("button", { onclick: () => store.set({ layer: id }) }, label); b.dataset.layer = id; return b; }));

  const draw = () => {
    const W = track.clientWidth, H = track.clientHeight, g = track.getContext("2d")!, x = (year: number) => ((year - FIRST_YEAR) / span) * W;
    track.width = W * devicePixelRatio; track.height = H * devicePixelRatio;
    g.scale(devicePixelRatio, devicePixelRatio);
    const totals = history.settlements.reduce((sum, s) => { s.population.forEach((p, i) => { sum[i]! += p; }); return sum; }, new Float64Array(span / YEARS_PER_TURN + 1)), peak = Math.max(...totals);
    g.beginPath(); g.moveTo(0, H);
    totals.forEach((p, i) => g.lineTo((i / (totals.length - 1)) * W, H - Math.sqrt(p / peak) * (H - 10)));
    g.lineTo(W, H); g.fillStyle = "rgba(214,178,112,.22)"; g.fill();
    for (const c of headlines) if (LOUD[c.kind]! >= 5) { g.fillStyle = c.kind === "eruption" || c.kind === "plague" ? "rgba(224,96,60,.9)" : "rgba(235,222,190,.75)"; g.fillRect(x(c.year), 0, 1.5, 7); }
  };
  const seek = (e: PointerEvent) => {
    const r = track.getBoundingClientRect(), share = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    store.set({ year: FIRST_YEAR + Math.round((share * span) / YEARS_PER_TURN) * YEARS_PER_TURN });
  };
  track.onpointerdown = (e) => { track.setPointerCapture(e.pointerId); store.set({ playing: false }); seek(e); };
  track.onpointermove = (e) => { if (track.hasPointerCapture(e.pointerId)) seek(e); };
  const toggle = () => store.set(store.state.playing ? { playing: false } : { playing: true, year: store.state.year >= LAST_YEAR ? FIRST_YEAR : store.state.year });
  play.onclick = toggle;
  document.addEventListener("keydown", (e) => { if (e.code === "Space" && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); toggle(); } });
  addEventListener("resize", draw);

  const announce = (from: number, to: number) => {
    const fresh = headlines.filter((c) => c.year > from && c.year <= to).sort((a, b) => LOUD[b.kind]! - LOUD[a.kind]!).slice(0, 2);
    for (const c of fresh) {
      const item = h("button.news", { onclick: () => { store.set({ playing: false, selected: { kind: "cause", id: c.id } }); if (c.cell >= 0) void view.flyTo(atlas.position(c.cell), 60_000, 0, -1); } }, h("span", {}, ago(c.year)), c.title);
      feed.prepend(item);
      setTimeout(() => item.remove(), 9000);
    }
    while (feed.childElementCount > 5) feed.lastChild!.remove();
  };

  const head = h("div.head"), rail = h("div.rail", {}, track, head);
  let clock = 0;
  view.onFrame((dt) => {
    if (!store.state.playing) return;
    clock += dt;
    if (clock < 0.1) return;
    clock = 0;
    const year = Math.min(LAST_YEAR, store.state.year + YEARS_PER_TURN);
    store.set({ year, playing: year < LAST_YEAR });
  });
  store.subscribe((now, before) => {
    when.textContent = ago(now.year);
    head.style.left = `${((now.year - FIRST_YEAR) / span) * 100}%`;
    play.textContent = now.playing ? "❚❚" : "▶";
    for (const b of layers.children) b.classList.toggle("on", (b as HTMLElement).dataset.layer === now.layer);
    if (now.playing && now.year > before.year) announce(before.year, now.year);
    if (now.layer !== before.layer || now.year !== before.year || now === before) view.setOverlay(atlas.colours(now.layer, now.year), 0.55);
  });
  requestAnimationFrame(draw);
  return h("footer.timeline", {}, feed, h("div.bar", {}, play, when, rail, layers));
}
