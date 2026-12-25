import type { World } from "../sim/people";
import { Tongues, type NameForm } from "../sim/tongues";
import { ago, h } from "./dom";
import type { Etymologist } from "./inspector";

const HOW = { coined: "coined in", worn: "worn down in", adapted: "taken into" } as const;

/** Tells the life of a town's name: what it first meant, and each change on the way to the present. */
export function etymologist(world: World): Etymologist {
  const tongues = Tongues.from(world.history.tongues);
  return (town, year) => {
    const last = town.names.findLast((n) => n.year <= year);
    if (!last) return null;
    const first = town.names.indexOf(last) - town.names.slice(0, town.names.indexOf(last) + 1).reverse().findIndex((n) => (n.form as NameForm).stages.length === 1);
    const story = tongues.explain(last.form as NameForm), former = town.names.slice(0, Math.max(0, first)).map((n) => n.text).filter((text) => text !== last.text);
    return h("section.etymology", {}, h("h3", {}, "The name"),
      h("p", {}, `“${story.gloss}”, from `, ...story.parts.flatMap((p, i) => [i > 0 ? " + " : "", h("em", {}, p.text), ` ${p.meaning}`]), "."),
      h("ol", {}, ...story.stages.map((s) => h("li", {},
        h("strong", {}, s.text), h("span.ipa", {}, ` /${s.ipa}/ `), h("span.how", {}, `${HOW[s.how]} ${s.tongueName}, ${ago(s.year)}`),
        ...s.steps.slice(0, 4).map((step) => h("div.law", {}, step.note))))),
      former.length > 0 && h("p.former", {}, `Earlier called ${[...new Set(former)].join(", ")}.`));
  };
}
