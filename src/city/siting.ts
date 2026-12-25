import { RADIUS, type Relief } from "../render/relief";
import { along, compass, cross, unit, type Vec } from "../render/vec";
import type { Settlement } from "../sim/people";

const BANK = 130, LOW_SHORE = -0.07, HIGH_SHORE = -0.014;

/** Moves each town from the middle of its grid cell to the spot its founders would have picked: the riverbank, the beach, or the flattest ground around. */
export function siteTowns(towns: readonly Settlement[], relief: Relief): Settlement[] {
  return towns.map((t) => ({ ...t, site: bestSite(t, relief) }));
}

function bestSite({ site, river, coastal, cell }: Settlement, relief: Relief): Vec {
  const options = river >= 0 ? banks(cell, river, relief) : [];
  if (options.length === 0) options.push(...rings(site));
  let best: Vec = site, bestScore = -Infinity;
  for (const p of options) {
    const away = Math.hypot(p[0] - site[0], p[1] - site[1], p[2] - site[2]) * RADIUS;
    if ((coastal ? 0.6 : 0) - away / 9000 < bestScore) continue;
    const height = relief.heightAt(...p), { east, north } = compass(p);
    if (relief.shore > 0 || relief.bank < 0) continue;
    const shoreline = coastal && relief.shore > LOW_SHORE && relief.shore < HIGH_SHORE ? 0.6 : 0;
    const rise = [east, north].map((way) => Math.abs(relief.heightAt(...unit(along(p, way, 160 / RADIUS))) - height) / 160);
    const score = shoreline - 4 * Math.max(...rise) - away / 9000 - (height < 1.5 ? 1 : 0);
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best;
}

/** Spots just back from either bank of a river, wherever it crosses the cell. */
function banks(cell: number, river: number, relief: Relief): Vec[] {
  const { first, segment, point, halfWidth, run: owner } = relief.data.channels, found: Vec[] = [];
  for (let k = first[cell]!; k < first[cell + 1]!; k += 2) {
    const s = segment[k]!, at = [...point.subarray(s * 3, s * 3 + 3)] as Vec, next = [...point.subarray(s * 3 + 3, s * 3 + 6)] as Vec;
    if (owner[s] !== river || relief.grid.nearest(...at) !== cell) continue;
    const aside = unit(cross(at, along(next, at, -1))), off = halfWidth[s]! + BANK;
    for (const side of [-1, 1]) found.push(unit(along(at, aside, (side * off) / RADIUS)));
  }
  return found;
}

function rings(site: Vec): Vec[] {
  const { east, north } = compass(site), found: Vec[] = [site];
  for (let r = 300; r <= 4500; r += 300) for (let i = 0; i < 12; i++) {
    const a = (i + (r % 600 ? 0.5 : 0)) * ((2 * Math.PI) / 12);
    found.push(unit(along(along(site, east, (Math.cos(a) * r) / RADIUS), north, (Math.sin(a) * r) / RADIUS)));
  }
  return found;
}
