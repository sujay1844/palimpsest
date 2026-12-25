import type { Cause } from "../core/causes";
import type { World } from "../sim/people";
import { ago, h } from "./dom";

const GLYPH: Partial<Record<Cause["kind"], string>> = {
  origin: "◉", plate: "⬡", collision: "⟩⟨", rift: "⟨⟩", hotspot: "▲", eruption: "▲", range: "⋀", climate: "☼", drought: "☼", river: "≈", lake: "≈", coast: "≋",
  deposit: "◆", domestication: "❀", people: "☗", language: "❝", word: "❝", settlement: "⌂", route: "⇢", polity: "♜", ruler: "♛", war: "⚔", faith: "✶",
  invention: "✦", plague: "☠", famine: "☠", ruin: "∴", monument: "⊓",
};

/** The strata beneath a thing: each layer is the reason for the one above, down to the birth of the planet. */
export function whyPanel(world: World, start: number, visit: (cause: Cause) => void): HTMLElement {
  const { chronicle } = world, list = h("ol.strata"), chain: number[] = [];
  const append = (id: number) => {
    const cause = chronicle.all[id]!, others = cause.because.slice(1);
    chain.push(id);
    const depth = chain.length, item = h("li.stratum", {},
      h("button.layer", { onclick: () => visit(cause), title: cause.cell >= 0 ? "Go there" : "" },
        h("span.glyph", {}, GLYPH[cause.kind] ?? "•"),
        h("span.when", {}, ago(cause.year)), h("strong", {}, cause.title), h("p", {}, cause.text)),
      others.length > 0 && h("div.also", {}, "also because ", ...others.map((o) => h("button.branch", { onclick: () => follow(depth, o) }, chronicle.all[o]!.title))));
    item.style.setProperty("--depth", String(depth));
    list.append(item);
  };
  const descend = (id: number | undefined) => { for (let at = id; at !== undefined; at = chronicle.all[at]!.because[0]) append(at); };
  /** Leaves the chain at a given depth and follows a different reason instead. */
  const follow = (depth: number, id: number) => {
    chain.length = depth;
    while (list.children.length > depth) list.lastChild!.remove();
    descend(id);
  };
  descend(start);
  return h("section.why", {}, h("h3", {}, "Why?"), list);
}
