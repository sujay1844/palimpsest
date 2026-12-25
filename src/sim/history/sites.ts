import type { Rng } from "../../core/rng";
import { BIOMES } from "../climate";
import type { Concept } from "../people";
import type { Planet } from "../planet";
import { CELL_KM2 } from "../scale";
import { neighbours } from "../tectonics";
import { steepness } from "../climate";

export type Feature =
  | "mouth" | "confluence" | "ford" | "bay" | "lake" | "pass" | "spring" | "salt" | "copper" | "iron" | "gold" | "soil";
type Ore = "salt" | "copper" | "iron" | "gold";

export interface Site { feature: Feature; worth: number }

/** What the land offers: how many people each cell can feed, and which places have a reason to become a town. */
export interface Land {
  capacity: Float32Array;
  sites: (Site | undefined)[];
  coastal: Uint8Array;
  steep: Float32Array;
  ore: Map<number, Ore>;
  causeOf(cell: number, feature: Feature): number;
}

export const FEATURE_WORDS: Record<Feature, readonly Concept[]> = {
  mouth: ["mouth", "river", "harbour"], confluence: ["river", "bridge", "market"], ford: ["ford", "bridge", "stone"],
  bay: ["bay", "harbour", "sea"], lake: ["lake", "fish"], pass: ["pass", "high", "eagle"], spring: ["spring", "tree", "holy"],
  salt: ["salt", "white"], copper: ["copper", "red"], iron: ["iron", "black"], gold: ["gold", "sun"], soil: ["field", "plain", "grain"],
};

export const FEATURE_REASON: Record<Feature, string> = {
  mouth: "where a great river meets the sea and every cargo must change boats",
  confluence: "where two rivers join, so that goods from both valleys pass its door",
  ford: "at the one place for days in either direction where the river can be waded",
  bay: "on a sheltered bay where boats can ride out a storm",
  lake: "on a lakeshore thick with fish", pass: "below the only easy crossing of the mountains",
  spring: "around a spring that never fails, in country with no other water",
  salt: "beside a deposit of salt, which everyone needs and few can find", copper: "on a hillside streaked green with copper ore",
  iron: "over red earth rich in iron", gold: "on a river whose gravel glittered with gold",
  soil: "on deep soil that returned more grain than its farmers could eat",
};

const ORE_TEXT: Record<Ore, [string, string]> = {
  salt: ["A bed of salt", "An arm of the sea was cut off, dried out under the sun, and left its salt behind."],
  copper: ["A vein of copper", "Hot water rising through the young mountains dissolved copper from the rock and laid it down in cracks."],
  iron: ["A bed of iron ore", "Iron rusted out of ancient seas and settled into thick red layers, later lifted into the hills."],
  gold: ["Gold in the gravel", "Rivers wore the mountain down grain by grain and dropped its gold where the current slackened."],
};

export function surveyLand(planet: Planet, rng: Rng): Land {
  const { grid, terrain: { elevation, cause }, climate, water, chronicle, tectonics } = planet, n = grid.count;
  const capacity = new Float32Array(n), coastal = new Uint8Array(n), steep = new Float32Array(n);
  const sites: (Site | undefined)[] = new Array(n), ore = new Map<number, Ore>(), joins = new Map<number, number>();
  for (const r of water.rivers) if (r.parent >= 0) {
    const at = water.flowTo[r.cells[0]!]!;
    joins.set(at, Math.max(joins.get(at) ?? 0, r.discharge));
  }
  for (let c = 0; c < n; c++) {
    if (elevation[c]! <= 0) continue;
    const near = Array.from(neighbours(grid, c)), sea = near.filter((m) => elevation[m]! <= 0).length;
    const flow = water.riverAt[c]! >= 0 ? water.discharge[c]! : 0, slope = (steep[c] = steepness(grid, elevation, c));
    const warm = climate.temperature[c]! + climate.seasonality[c]! > 9 ? 1 : 0.05;
    coastal[c] = sea > 0 ? 1 : 0;
    // Rivers bring water to dry fields and fresh silt every year, so deserts can still feed cities along their banks.
    const watered = warm * Math.min(1, flow / 260) * Math.exp(-slope / 300);
    const farmed = Math.max(climate.fertility[c]!, watered * 0.95) + watered * 0.5;
    capacity[c] = CELL_KM2 * (0.12 * warm + 7 * farmed + (sea > 0 ? 0.9 * warm : 0));
    if (warm < 1) continue;

    const roll = rng.next(), dry = ["desert", "cold desert"].includes(BIOMES[climate.biome[c]!]!);
    const mountain = tectonics.continental[0] !== undefined && slope > 260, options: Site[] = [];
    const add = (feature: Feature, worth: number) => options.push({ feature, worth });
    const river = water.riverAt[c]! >= 0 ? water.rivers[water.riverAt[c]!]! : undefined;
    if (river && river.parent < 0 && river.cells[0] === c && flow > 60) add("mouth", 0.9 + Math.min(0.8, flow / 1500));
    if ((joins.get(c) ?? 0) > 30) add("confluence", 0.75 + Math.min(0.6, joins.get(c)! / 400));
    if (flow > 45 && flow < 900 && slope > 70 && roll < 0.3) add("ford", 0.8);
    if (sea >= 1 && sea <= 2 && roll > 0.55) add("bay", 0.6);
    if (near.some((m) => water.lake[m]! > 0)) add("lake", 0.6);
    if (elevation[c]! > 700 && isSaddle(near.map((m) => elevation[m]! - elevation[c]!))) add("pass", 0.55);
    if (dry && roll < 0.035) add("spring", 0.75);
    const found: Ore | undefined = mountain && roll < 0.016 ? "copper" : mountain && roll < 0.034 ? "iron"
      : flow > 20 && slope > 200 && roll < 0.05 ? "gold" : (dry || sea > 0) && roll > 0.988 ? "salt" : undefined;
    if (found) { ore.set(c, found); add(found, found === "gold" ? 1.3 : 0.95); }
    if (climate.fertility[c]! > 0.45 || watered > 0.4) add("soil", 0.3 + capacity[c]! / 1500);
    sites[c] = options.sort((a, b) => b.worth - a.worth)[0];
  }

  const known = new Map<string, number>();
  const once = (key: string, make: () => number) => known.get(key) ?? (known.set(key, make()), known.get(key)!);
  const causeOf = (cell: number, feature: Feature): number => {
    const ground = cause[cell]!, year = -10_500;
    if (feature === "salt" || feature === "copper" || feature === "iron" || feature === "gold") {
      const [title, text] = ORE_TEXT[feature];
      return once(`ore${cell}`, () => chronicle.record({ kind: "deposit", year, cell, title, text, because: [ground] }));
    }
    const river = water.riverAt[cell]!;
    if (["mouth", "confluence", "ford"].includes(feature)) return water.rivers[river]!.cause;
    if (feature === "bay") return once(`coast${ground}`, () => chronicle.record({
      kind: "coast", year, cell, title: "The sea rises to its present shore", because: [ground],
      text: "Melting ice lifted the sea over the low ground and drowned the valley mouths, leaving bays and inlets.",
    }));
    if (feature === "lake") return once(`lake${ground}`, () => chronicle.record({
      kind: "lake", year, cell, title: "A basin fills with water", because: [ground],
      text: "The land here had sunk or been dammed, and rivers filled the hollow before they could find a way out.",
    }));
    if (feature === "pass") return ground;
    const biome = BIOMES[climate.biome[cell]!]!, irrigated = river >= 0 && water.discharge[cell]! > 80;
    if (irrigated) return water.rivers[river]!.cause;
    return once(`climate${biome}${ground}`, () => chronicle.record({
      kind: "climate", year, cell, title: `A ${biome} climate settles in`, because: [ground],
      text: `As the ice withdrew, the winds and the shape of the land gave this country about ${Math.round(climate.rain[cell]! / 50) * 50} mm of rain a year.`,
    }));
  };
  return { capacity, sites, coastal, steep, ore, causeOf };
}

/** Lower ground on two opposite sides and higher ground on the others. */
function isSaddle(around: number[]): boolean {
  let turns = 0;
  around.forEach((h, i) => { if (h > 0 !== around[(i + 1) % around.length]! > 0) turns++; });
  return turns >= 4;
}
