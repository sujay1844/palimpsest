import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Biome } from "../sim/climate";
import type { Settlement } from "../sim/people";
import { figure, folkMaterial, gatherFolk, lightHearths, smokeMaterial, type Crowd } from "./life";
import type { Bridge, Building, BuildingKind, TownPlan, Wall } from "./plan";
import { TOWN_FRAG, TOWN_VERT } from "./shaders/town";

/** Metres above sea level at a point east (x) and north (y) of the site. */
export type LocalHeight = (x: number, y: number) => number;

const KINDS: readonly BuildingKind[] = ["hut", "house", "tenement", "hall", "warehouse"];
interface Style { roofs: readonly number[]; walls: readonly number[]; /** Steepness of roofs; 0 is flat. */ pitch: number }
/** People build with what their land gives them, and roof against the weather it sends. */
const STYLES = {
  tile: { roofs: [0x8f5540, 0x9c6349, 0x7f4a39, 0xa37454, 0x866050, 0x74513f], walls: [0xe0d6c0, 0xd3c2a2, 0xc8b18c, 0xd8cdbc, 0xc2a588, 0xb9aa92], pitch: 0.85 },
  mudbrick: { roofs: [0xa8926c, 0x9b8561, 0xb5a07a, 0x8f7a58], walls: [0xb99c72, 0xab8d64, 0xc7ae86, 0xa28559, 0xd6c7a6], pitch: 0.05 },
  thatch: { roofs: [0x857046, 0x74633f, 0x94804f, 0x665838, 0x7d6a40], walls: [0x86704f, 0x9c8767, 0xb8a582, 0x77613f], pitch: 1.45 },
  slate: { roofs: [0x565b60, 0x62605f, 0x6a584c, 0x76594b, 0x4b5056, 0x6e6458], walls: [0xd2c8b5, 0xb5a78f, 0xc4b092, 0x9f9282, 0x8d7f6d, 0xddd5c6], pitch: 1.2 },
  timber: { roofs: [0x4f4539, 0x5d5745, 0x465040, 0x64543f, 0x3f3b35], walls: [0x6f5239, 0x7c5c40, 0x5e4632, 0x8c6b4b, 0x9a8265], pitch: 1.55 },
} satisfies Record<string, Style>;
const HALLS = [0x55696c, 0x5f7472, 0x6f6448];

const STYLE_OF: Partial<Record<Biome, keyof typeof STYLES>> = {
  desert: "mudbrick", "cold desert": "mudbrick", rainforest: "thatch", "monsoon forest": "thatch", temperate: "slate", "temperate rainforest": "slate", boreal: "timber", tundra: "timber", alpine: "timber", ice: "timber",
};
const FAR_FUTURE = 1e9;

export type Attributes = Record<string, { array: Float32Array<ArrayBuffer>; width: number }>;
/** A town as plain arrays, ready to cross between threads: many copies of a few buildings, and one solid piece for the rest. */
export interface TownShape { lots: { kind: BuildingKind; count: number; each: Attributes }[]; solid: Attributes | null; folk: Crowd; smoke: Crowd }

/** Shapes a town in metres, with x east, y up and z south of its site. Everything is present at once; the year on show decides what stands. */
export function shapeTown(town: Settlement, plan: TownPlan, ground: LocalHeight, biome: Biome): TownShape {
  const end = town.ended ?? FAR_FUTURE, style = STYLES[STYLE_OF[biome] ?? "tile"];
  const lots = KINDS.map((kind) => ({ kind, buildings: plan.buildings.filter((b) => b.kind === kind) })).filter((l) => l.buildings.length > 0)
    .map(({ kind, buildings }) => ({ kind, count: buildings.length, each: describe(buildings, ground, end, style) }));
  const solids = [
    ...plan.streets.map((s) => ribbon(s.points, s.width, s.year, end, ground, 0.12, 0xa08f74)),
    ...plan.walls.flatMap((w) => wallParts(w, ground)),
    ...plan.bridges.map((b) => bridge(b, end + 180, ground)),
    ...plan.monuments.map((m) => monument(m.kind, m.size).rotateY(m.angle).translate(m.x, ground(m.x, m.y), -m.y)).map((g, i) => dated(g, plan.monuments[i]!.year, FAR_FUTURE)),
  ];
  const folk = gatherFolk(plan.streets, Math.max(...town.population), end, ground, String(town.id)), smoke = lightHearths(plan.buildings, style.pitch, end, ground);
  if (solids.length === 0) return { lots, solid: null, folk, smoke };
  const { attributes } = mergeGeometries(solids);
  return { lots, folk, smoke, solid: Object.fromEntries(Object.entries(attributes).map(([name, a]) => [name, { array: Float32Array.from(a.array), width: a.itemSize }])) };
}

export type TownMaterials = Record<"building" | "solid" | "folk" | "smoke", THREE.ShaderMaterial>;
export const townMaterials = (uniforms: Record<string, THREE.IUniform>): TownMaterials => ({ building: townMaterial(uniforms, true), solid: townMaterial(uniforms, false), folk: folkMaterial(uniforms), smoke: smokeMaterial(uniforms) });

/** Puts a shaped town together for drawing. */
export function raiseTown({ lots, solid, folk, smoke }: TownShape, materials: TownMaterials): THREE.Group {
  const group = new THREE.Group();
  const many = (shape: THREE.BufferGeometry, { count, each }: Crowd, material: THREE.Material) => {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(shape.index);
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
    for (const [name, { array, width }] of Object.entries(each)) g.setAttribute(name, new THREE.InstancedBufferAttribute(array, width));
    g.instanceCount = count;
    const mesh = new THREE.Mesh(g, material);
    group.add(mesh);
    return mesh;
  };
  for (const lot of lots) many(shapeOf(lot.kind), lot, materials.building);
  many(figure(), folk, materials.folk).name = "folk";
  many(new THREE.PlaneGeometry(2, 2), smoke, materials.smoke).name = "smoke";
  if (solid) {
    const g = new THREE.BufferGeometry();
    for (const [name, { array, width }] of Object.entries(solid)) g.setAttribute(name, new THREE.BufferAttribute(array, width));
    group.add(new THREE.Mesh(g, materials.solid));
  }
  for (const mesh of group.children) mesh.frustumCulled = false;
  return group;
}

export function disposeTown(group: THREE.Group): void {
  for (const child of group.children as THREE.Mesh[]) child.geometry.dispose();
}

function describe(lots: Building[], ground: LocalHeight, end: number, { roofs, walls, pitch }: Style): Attributes {
  const n = lots.length, place = new Float32Array(n * 4), size = new Float32Array(n * 4), roof = new Float32Array(n * 3), wall = new Float32Array(n * 3), life = new Float32Array(n * 2), fate = new Float32Array(n * 2);
  const colour = new THREE.Color();
  lots.forEach((b, i) => {
    place.set([b.x, ground(b.x, b.y), -b.y, b.angle], i * 4);
    size.set([b.width, b.height, b.depth, b.shade], i * 4);
    const cover = b.kind === "hall" && pitch > 0.5 ? HALLS : b.kind === "hut" ? STYLES.thatch.roofs : roofs;
    colour.setHex(cover[Math.floor(b.shade * 97) % cover.length]!).multiplyScalar(0.85 + 0.3 * ((b.shade * 13) % 1)).toArray(roof, i * 3);
    colour.setHex(b.kind === "hut" ? 0x9c8460 : walls[Math.floor(b.shade * 53) % walls.length]!).toArray(wall, i * 3);
    life.set([b.year, end], i * 2);
    fate.set([b.cleared ?? FAR_FUTURE, b.kind === "hut" ? 1 : pitch], i * 2);
  });
  return { aPlace: { array: place, width: 4 }, aSize: { array: size, width: 4 }, aRoof: { array: roof, width: 3 }, aWall: { array: wall, width: 3 }, aLife: { array: life, width: 2 }, aFate: { array: fate, width: 2 } };
}

/** Unit shapes: footprint 1 x 1, walls from 0 to 1, roof above. Walls continue below ground so that slopes never show a gap. */
function shapeOf(kind: BuildingKind): THREE.BufferGeometry {
  if (kind === "hut") return tag([[new THREE.CylinderGeometry(0.46, 0.5, 2, 9, 1, true).translate(0, 0, 0), 0], [new THREE.ConeGeometry(0.66, 0.95, 9).translate(0, 1.4, 0), 1]]);
  const body = new THREE.BoxGeometry(1, 2, 1).translate(0, 0, 0), rise = kind === "tenement" ? 0.22 : kind === "warehouse" ? 0.5 : 0.62, hip = kind === "hall" ? 0.24 : 0;
  const o = 0.56, r = 0.5 + (hip ? -hip : 0.06), top = 1 + rise;
  const p = [
    [-o, 1, o], [o, 1, o], [r, top, 0], [-o, 1, o], [r, top, 0], [-r, top, 0], [o, 1, -o], [-o, 1, -o], [-r, top, 0], [o, 1, -o], [-r, top, 0], [r, top, 0],
    [o, 1, o], [o, 1, -o], [r, top, 0], [-o, 1, -o], [-o, 1, o], [-r, top, 0], [-o, 0.99, o], [-o, 0.99, -o], [o, 0.99, -o], [-o, 0.99, o], [o, 0.99, -o], [o, 0.99, o]].flat();
  const roof = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  roof.computeVertexNormals();
  // From inside the roof up to y = 2 + rise, which the shader sets a little above the ridge however tall the house.
  const chimney = new THREE.BoxGeometry(0.06, 1 + rise, 0.075).translate(0.27, 1.5 + rise / 2, 0.1);
  return tag(kind === "hall" || kind === "warehouse" ? [[body, 0], [roof, 1]] : [[body, 0], [roof, 1], [chimney, 0]]);
}

function tag(parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([g, roof]) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute("uv");
    return flat.setAttribute("roof", new THREE.Float32BufferAttribute(new Float32Array(flat.getAttribute("position").count).fill(roof), 1));
  }));
}

function dated(g: THREE.BufferGeometry, year: number, end: number, hex?: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.getAttribute("position").count;
  flat.deleteAttribute("uv");
  flat.setAttribute("aLife", new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? end : year)), 2));
  if (hex !== undefined || !flat.getAttribute("aWall")) {
    const c = new THREE.Color(hex ?? 0xe8ddc6);
    flat.setAttribute("aWall", new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => c.toArray()[i % 3]!), 3));
  }
  return flat;
}

/** A flat strip laid over the ground along a path. */
function ribbon(path: [number, number][], width: number, year: number, end: number, ground: LocalHeight, lift: number, hex: number): THREE.BufferGeometry {
  const p: number[] = [], index: number[] = [], points = path.flatMap(([x, y], i): [number, number][] => {
    const [bx, by] = path[i + 1] ?? [x, y], parts = Math.max(1, Math.min(8, Math.round(Math.hypot(bx - x, by - y) / 4)));
    return i + 1 === path.length ? [[x, y]] : Array.from({ length: parts }, (_, k) => [x + ((bx - x) * k) / parts, y + ((by - y) * k) / parts]);
  });
  points.forEach(([x, y], i) => {
    const [ax, ay] = points[Math.max(0, i - 1)]!, [bx, by] = points[Math.min(points.length - 1, i + 1)]!, l = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / l) * (width / 2), ny = ((bx - ax) / l) * (width / 2);
    for (const s of [1, 0, -1]) p.push(x + nx * s, ground(x + nx * s, y + ny * s) + lift, -(y + ny * s));
    if (i > 0) for (const k of [0, 1]) { const a = (i - 1) * 3 + k, b = i * 3 + k; index.push(a, a + 1, b, b, a + 1, b + 1); }
  });
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return dated(g, year, end === FAR_FUTURE ? end : end + 400, hex);
}

function wallParts({ points, gates, breaks, year }: Wall, ground: LocalHeight): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [], stone = 0xb3a893;
  points.forEach(([x, y], i) => {
    if (breaks.includes(i)) return;
    const [bx, by] = points[(i + 1) % points.length]!, length = Math.hypot(bx - x, by - y), angle = Math.atan2(by - y, bx - x);
    const gate = gates.includes(i), base = Math.min(ground(x, y), ground(bx, by));
    if (!gate && ![...gates, ...breaks].includes((i + 1) % points.length)) {
      parts.push(new THREE.BoxGeometry(length, 12, 2.4).rotateY(angle).translate((x + bx) / 2, base + 1, -(y + by) / 2));
      for (let k = 0; k < length / 2.6; k++) {
        const t = (k + 0.5) / (length / 2.6);
        parts.push(new THREE.BoxGeometry(1.3, 1, 0.7).rotateY(angle).translate(x + (bx - x) * t, base + 7.5, -(y + (by - y) * t)));
      }
    }
    if (i % 4 === 0 || gate) parts.push(new THREE.CylinderGeometry(3.2, 3.6, 17, 10).translate(x, base + 2.5, -y), new THREE.ConeGeometry(3.9, 3.6, 10).translate(x, base + 12.6, -y));
  });
  return parts.map((g) => dated(g, year, FAR_FUTURE, stone));
}

function bridge({ from, to, width, year }: Bridge, end: number, ground: LocalHeight): THREE.BufferGeometry {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]), angle = Math.atan2(to[1] - from[1], to[0] - from[0]), deck = Math.max(ground(...from), ground(...to)) + 0.6;
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(length + 6, 1.2, width + 1.4)], piers = Math.max(1, Math.round(length / 14) - 1);
  for (const side of [-1, 1]) parts.push(new THREE.BoxGeometry(length + 6, 1.1, 0.5).translate(0, 1.1, (side * (width + 0.9)) / 2));
  for (let i = 1; i <= piers; i++) parts.push(new THREE.BoxGeometry(2.6, 12, width + 2.6).translate(-length / 2 + (i * length) / (piers + 1), -6, 0));
  return dated(mergeGeometries(parts).rotateY(angle).translate((from[0] + to[0]) / 2, deck, -(from[1] + to[1]) / 2), year, end, 0xb8ab95);
}

function monument(kind: TownPlan["monuments"][number]["kind"], s: number): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  const column = (x: number, z: number, h: number, y: number) => new THREE.CylinderGeometry(s * 0.028, s * 0.034, h, 10).translate(x, y + h / 2, z);
  const parts: THREE.BufferGeometry[] = [];
  if (kind === "temple") {
    for (let i = 0; i < 4; i++) parts.push(box(s * (1.1 - i * 0.05), 1, s * (0.8 - i * 0.05), 0, i));
    for (let i = 0; i < 8; i++) for (const z of [-1, 1]) parts.push(column(-s * 0.42 + (i * s * 0.84) / 7, z * s * 0.27, s * 0.36, 4));
    for (let j = 1; j < 4; j++) for (const x of [-1, 1]) parts.push(column(x * s * 0.42, -s * 0.27 + (j * s * 0.54) / 4, s * 0.36, 4));
    const roof = new THREE.CylinderGeometry(s * 0.36, s * 0.36, s * 0.94, 3).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.38, 1).translate(0, 4 + s * 0.36 + s * 0.13, 0);
    parts.push(box(s * 0.62, s * 0.36, s * 0.34, 0, 4), box(s * 0.94, 1.2, s * 0.62, 0, 4 + s * 0.35), roof);
  }
  if (kind === "palace") {
    parts.push(box(s * 1.1, s * 0.24, s * 0.8), box(s * 0.62, s * 0.2, s * 0.5, 0, s * 0.24), new THREE.SphereGeometry(s * 0.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, s * 0.44, 0));
    for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(new THREE.CylinderGeometry(s * 0.07, s * 0.08, s * 0.44, 10).translate(x * s * 0.53, s * 0.22, z * s * 0.38), new THREE.ConeGeometry(s * 0.1, s * 0.16, 10).translate(x * s * 0.53, s * 0.52, z * s * 0.38));
  }
  if (kind === "tomb") for (let i = 0; i < 7; i++) parts.push(box(s * (1.3 - i * 0.18), s * 0.12, s * (1.3 - i * 0.18), 0, i * s * 0.12));
  if (kind === "lighthouse") parts.push(box(s * 0.8, s * 0.3, s * 0.8), box(s * 0.44, s * 1.1, s * 0.44, 0, s * 0.3), new THREE.CylinderGeometry(s * 0.14, s * 0.18, s * 0.6, 12).translate(0, s * 1.7, 0), new THREE.ConeGeometry(s * 0.2, s * 0.24, 12).translate(0, s * 2.12, 0));
  if (kind === "academy") {
    for (const z of [-1, 1]) parts.push(box(s * 1.1, s * 0.26, s * 0.2, 0, 0, z * s * 0.45));
    for (const x of [-1, 1]) parts.push(box(s * 0.2, s * 0.26, s * 1.1, x * s * 0.45, 0, 0));
    parts.push(new THREE.CylinderGeometry(s * 0.1, s * 0.12, s * 0.6, 12).translate(0, s * 0.3, 0));
  }
  return mergeGeometries(parts.map((g) => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute("uv"); return f; }));
}

/** Lit by the same sun, sky and shadows as the land. Buildings rise out of the ground in their year and crumble once the town is deserted. */
function townMaterial(uniforms: Record<string, THREE.IUniform>, instanced: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, defines: instanced ? { INSTANCED: "" } : {}, vertexShader: TOWN_VERT, fragmentShader: TOWN_FRAG,
    side: instanced ? THREE.FrontSide : THREE.DoubleSide, polygonOffset: !instanced, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
}
