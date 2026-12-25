import type { Group } from "three";
import type { CameraInfo, View } from "../render";
import { metresApart } from "../render/works";
import { turnOf, type Settlement } from "../sim/people";
import { fieldsFor, radiusFor } from "./footprint";
import { disposeTown, raiseTown, townMaterials } from "./scene";

const LOAD = 13_000, KEEP = 18_000, CEILING = 16_000, MOST = 7, LOOK_EVERY = 0.25;

interface Standing { town: Settlement; group: Group | null; clearing: { radius: number; undo: () => void } | null }

/** Keeps the towns around the camera built, each as it was in the year on show. */
export function createTowns(view: View, towns: readonly Settlement[], cellOf: (p: ArrayLike<number>) => number, near: { first: Uint32Array; near: Uint32Array }) {
  const materials = townMaterials(view.uniforms), standing = new Map<number, Standing>();
  let year = 0, waited = 0, last: number | undefined;

  const drop = (id: number) => {
    const { group, clearing } = standing.get(id)!;
    if (group) { view.release(group); disposeTown(group); }
    clearing?.undo();
    standing.delete(id);
  };
  const build = async (town: Settlement) => {
    const entry: Standing = { town, group: null, clearing: null };
    standing.set(town.id, entry);
    const shape = await view.crew.run("town", town);
    if (standing.get(town.id) !== entry) return;
    entry.group = view.anchor(raiseTown(shape, materials), town.site, 0);
    show(entry);
  };
  /** Woods stand back from the fields, and come back when the people leave. */
  const show = (entry: Standing) => {
    const { town, group } = entry, people = town.population[turnOf(year)]!, begun = year >= town.founded, radius = Math.max(fieldsFor(people) * 0.92, begun ? radiusFor(people) : 0);
    if (group) group.visible = begun;
    for (const part of group?.children ?? []) if (part.name) part.visible = metresApart(town.site, view.info.up) < radiusFor(people) + (part.name === "folk" ? 900 : 3500) && view.info.aboveGround < (part.name === "folk" ? 900 : 3500);
    if (Math.abs(radius - (entry.clearing?.radius ?? 0)) <= 0.12 * radius) return;
    entry.clearing?.undo();
    entry.clearing = radius > 0 ? { radius, undo: view.clear(town.site, radius, begun ? radiusFor(people) : 0) } : null;
  };

  const look = (info: CameraInfo) => {
    const from = info.up, far = (t: Settlement) => metresApart(t.site, from), here = cellOf(from);
    const around = info.aboveGround > CEILING ? [] : [...near.near.subarray(near.first[here]!, near.first[here + 1]!)].map((id) => towns[id]!);
    const wanted = around.filter((t) => far(t) < LOAD && (t.ended === null || radiusFor(Math.max(...t.population)) > 90)).sort((a, b) => far(a) - far(b)).slice(0, MOST);
    for (const { town } of [...standing.values()]) if (info.aboveGround > CEILING * 1.3 || far(town) > KEEP) drop(town.id);
    for (const t of wanted) if (!standing.has(t.id)) void build(t);
    for (const entry of standing.values()) show(entry);
  };

  const remove = view.addLayer({
    update(info) {
      waited += info.seconds - (last ?? info.seconds);
      last = info.seconds;
      if (waited < LOOK_EVERY) return;
      waited = 0;
      look(info);
    },
    dispose() { [...standing.keys()].forEach(drop); Object.values(materials).forEach((m) => m.dispose()); },
  });
  return {
    setYear(y: number) { year = y; view.uniforms.uYear.value = y; },
    /** True while a town near the camera is still being built. */
    get busy() { return [...standing.values()].some((s) => !s.group); },
    look: () => look(view.info),
    remove,
  };
}
