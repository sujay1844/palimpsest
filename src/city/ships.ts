import { BufferAttribute, BufferGeometry, DoubleSide, Float32BufferAttribute, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from "three";
import { Rng } from "../core/rng";
import type { CameraInfo, View } from "../render";
import { RADIUS } from "../render/relief";
import { along, compass, cross, dot, length, times, unit, type Vec } from "../render/vec";
import { turnOf, type World } from "../sim/people";
import { SHIP_FRAG, SHIP_VERT } from "./shaders/ships";

const MOST = 90, REACH = 45_000, CEILING = 30_000, APART = 13_000, SPEED = 4.5, LOOK_EVERY = 1.5;

interface Voyage { path: Vec[]; reach: number[]; start: number; back: boolean; opened: number; closed: number; seed: number }
interface Boat { at(seconds: number): { spot: Vec; ahead: Vec }; size: number; seed: number }

/** Merchants under way along every open sea route, and fishing boats off every waterside town. */
export function createShips(view: View, { seed, grid, history: { routes, settlements } }: World) {
  const place = (c: number): Vec => [grid.pos[c * 3]!, grid.pos[c * 3 + 1]!, grid.pos[c * 3 + 2]!];
  const voyages = routes.filter((r) => r.kind === "sea").flatMap((r, k): Voyage[] => {
    const rng = new Rng(`${seed}/ships${k}`), path = r.cells.map(place), reach = [0];
    for (let i = 1; i < path.length; i++) reach.push(reach[i - 1]! + length(along(path[i]!, path[i - 1]!, -1)) * RADIUS);
    const whole = reach[reach.length - 1]!;
    return Array.from({ length: Math.ceil(whole / APART) }, (_, i) => ({ path, reach, start: (i + rng.next()) * APART, back: rng.next() < 0.5, opened: r.opened, closed: r.closed ?? Infinity, seed: rng.next() }));
  });

  const sail = ({ path, reach, start, back }: Voyage, seconds: number) => {
    const whole = reach[reach.length - 1]!, run = (start + seconds * SPEED) % whole, s = back ? whole - run : run;
    let i = 0;
    while (i < path.length - 2 && reach[i + 1]! < s) i++;
    const p = [path[Math.max(0, i - 1)]!, path[i]!, path[i + 1]!, path[Math.min(path.length - 1, i + 2)]!], t = (s - reach[i]!) / (reach[i + 1]! - reach[i]!);
    // A Catmull-Rom curve, so that courses bend instead of turning at every cell.
    const mix = (w: number[]) => w.reduce<Vec>((sum, k, j) => along(sum, p[j]!, k), [0, 0, 0]);
    const spot = unit(mix([-t + 2 * t * t - t ** 3, 2 - 5 * t * t + 3 * t ** 3, t + 4 * t * t - 3 * t ** 3, t ** 3 - t * t].map((w) => w / 2)));
    const ahead = mix([-1 + 4 * t - 3 * t * t, -10 * t + 9 * t * t, 1 + 8 * t - 9 * t * t, 3 * t * t - 2 * t].map((w) => w / 2));
    return { spot, ahead: unit(along(times(ahead, back ? -1 : 1), spot, -dot(ahead, spot) * (back ? -1 : 1))) };
  };
  /** A small boat that circles over its fishing ground. */
  const fish = (centre: Vec, phase: number) => (seconds: number) => {
    const { east, north } = compass(centre), a = seconds / 60 + phase * 40, wide = 70 / RADIUS;
    return { spot: unit(along(along(centre, east, Math.cos(a) * wide), north, Math.sin(a) * wide)), ahead: along(times(east, -Math.sin(a)), north, Math.cos(a)) };
  };

  const shape = vessel(), geometry = new InstancedBufferGeometry(), each = { aSpot: 3, aAhead: 3, aKind: 2 };
  for (const name of ["position", "normal", "part"]) geometry.setAttribute(name, shape.getAttribute(name));
  for (const [name, width] of Object.entries(each)) geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(MOST * width), width));
  const material = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: SHIP_VERT, fragmentShader: SHIP_FRAG, uniforms: view.uniforms, side: DoubleSide });
  const fleet = new Mesh(geometry, material);
  fleet.frustumCulled = false;
  geometry.instanceCount = 0;
  let year = 0, waited = Infinity, last = 0, afloat: Boat[] = [];
  const grounds = new Map<number, Vec[]>();
  /** Open water near a town where boats can fish. */
  const groundsOf = (id: number): Vec[] => {
    const known = grounds.get(id);
    if (known) return known;
    const { site } = settlements[id]!, rng = new Rng(`${seed}/boats${id}`), { east, north } = compass(site);
    const spots = Array.from({ length: 40 }, () => { const a = rng.range(0, 2 * Math.PI), r = rng.range(120, 2600) / RADIUS; return unit(along(along(site, east, Math.cos(a) * r), north, Math.sin(a) * r)); });
    const clear = spots.filter((p) => { const { east: e, north: n } = compass(p); return [0, 1, 2, 3].every((q) => view.waterAt(unit(along(along(p, e, (Math.cos(q * 1.57) * 90) / RADIUS), n, (Math.sin(q * 1.57) * 90) / RADIUS)))); });
    grounds.set(id, clear);
    return clear;
  };

  const look = ({ up, seconds, aboveGround }: CameraInfo) => {
    if (aboveGround > CEILING) { afloat = []; return; }
    const turn = turnOf(year), near = Math.cos(REACH / RADIUS);
    const traders = voyages.filter((v) => v.opened <= year && year < v.closed).flatMap((v): (Boat & { far: number })[] => {
      const { spot } = sail(v, seconds), close = dot(spot, up);
      return close > near ? [{ at: (s) => sail(v, s), size: 0.85 + v.seed * 0.5, seed: v.seed, far: 1 - close }] : [];
    });
    const fishers = settlements.filter((t) => t.population[turn]! > 0 && (t.coastal || t.river >= 0) && dot(t.site, up) > near).flatMap((t) =>
      groundsOf(t.id).slice(0, 2 + Math.floor(t.population[turn]! / 5000)).map((p, i): Boat & { far: number } => ({ at: fish(p, (i * 0.618) % 1), size: 0.42, seed: (i * 0.377) % 1, far: 1 - dot(p, up) })));
    afloat = [...traders, ...fishers].sort((a, b) => a.far - b.far).slice(0, MOST);
  };

  const remove = view.addLayer({
    object: fleet,
    update(info) {
      waited += info.seconds - last;
      last = info.seconds;
      if (waited > LOOK_EVERY) { waited = 0; look(info); }
      const [spots, aheads, kinds] = Object.keys(each).map((name) => geometry.getAttribute(name) as BufferAttribute) as [BufferAttribute, BufferAttribute, BufferAttribute];
      let n = 0;
      for (const { at, size, seed: s } of afloat) {
        const { spot, ahead } = at(info.seconds);
        if (!view.waterAt(spot)) continue;
        spots.setXYZ(n, ...along(times(spot, RADIUS), info.position, -1));
        aheads.setXYZ(n, ...ahead);
        kinds.setXY(n++, size, s);
      }
      geometry.instanceCount = n;
      fleet.visible = n > 0;
      for (const a of [spots, aheads, kinds]) a.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  });
  return { setYear(y: number) { year = y; waited = Infinity; }, remove };
}

/** A round-bellied sailing ship 16 m long with x to starboard, y up and z ahead. Parts: 0 hull, 1 sail, 2 mast, 3 wake. */
function vessel(): BufferGeometry {
  const p: number[] = [], n: number[] = [], part: number[] = [];
  const face = (kind: number, ...corners: Vec[]) => {
    const [a, b, c] = corners as [Vec, Vec, Vec], normal = unit(cross(along(b, a, -1), along(c, a, -1)));
    for (let i = 1; i < corners.length - 1; i++) for (const v of [a, corners[i]!, corners[i + 1]!]) { p.push(...v); n.push(...normal); part.push(kind); }
  };
  const ribs = 10, rib = (i: number) => {
    const z = -8 + (16 * i) / ribs, t = i / ribs, wide = 2.4 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.86)) ** 0.7, rail = 1.5 + 1.7 * (2 * t - 1) ** 4 + (t < 0.2 ? 0.5 : 0);
    return { z, wide, rail };
  };
  for (let i = 0; i < ribs; i++) {
    const a = rib(i), b = rib(i + 1);
    for (const s of [1, -1]) {
      face(0, [s * a.wide * 0.5, -0.8, a.z], [s * b.wide * 0.5, -0.8, b.z], [s * b.wide, b.rail, b.z], [s * a.wide, a.rail, a.z]);
    }
    face(2, [-a.wide * 0.92, a.rail - 0.5, a.z], [a.wide * 0.92, a.rail - 0.5, a.z], [b.wide * 0.92, b.rail - 0.5, b.z], [-b.wide * 0.92, b.rail - 0.5, b.z]);
  }
  for (const [x, z] of [[0.14, 0], [0, 0.14]] as const) face(2, [-x, 0, 0.6 - z], [x, 0, 0.6 + z], [x, 12.4, 0.6 + z], [-x, 12.4, 0.6 - z]);
  // The sail bellies forward.
  const at = (u: number, v: number): Vec => [(u - 0.5) * (8.4 - v), 3 + v * 8.4, 0.9 + 2 * Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.15 + 0.8 * (1 - v)))];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) face(1, at(i / 6, j / 5), at((i + 1) / 6, j / 5), at((i + 1) / 6, (j + 1) / 5), at(i / 6, (j + 1) / 5));
  for (const s of [1, -1]) face(3, [0, 0.12, 8.2], [s * 1.0, 0.12, 5.5], [s * 7.5, 0.12, -22], [s * 6.3, 0.12, -22]);
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(p, 3)).setAttribute("normal", new Float32BufferAttribute(n, 3)).setAttribute("part", new Float32BufferAttribute(part, 1));
}
