import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Settlement } from "../sim/people";
import type { Building, BuildingKind, TownPlan } from "./plan";

export interface TownUniforms {
  uYear: { value: number };
  uSun: { value: THREE.Vector3 };
  uSunColour: { value: THREE.Color };
  uSkyColour: { value: THREE.Color };
  /** 0 by day, 1 in the dark, when windows are lit. */
  uNight: { value: number };
}

/** Metres above sea level at a point east (x) and north (y) of the site. */
export type LocalHeight = (x: number, y: number) => number;

const ROOFS: Record<BuildingKind, readonly number[]> = {
  hut: [0xa58b5c, 0x8f7a52, 0xb59c6c], house: [0xa9543a, 0xb8654a, 0x94492f, 0x9c6a4c], tenement: [0x8c4432, 0x7a3f33, 0x9a5540],
  hall: [0x4f6a72, 0x57727a, 0x8a5a3a], warehouse: [0x5e5148, 0x6b5c50, 0x54483f],
};
const WALLS = [0xe6dac0, 0xd9c7a3, 0xcbb48f, 0xded3c2, 0xc9a98a, 0xbfae94] as const;
const FAR_FUTURE = 1e9;

/** Builds a town in metres, with x east, y up and z south of its site. Everything is present at once; the year uniform decides what stands. */
export function buildTown(town: Settlement, plan: TownPlan, ground: LocalHeight, shared: TownUniforms): THREE.Group {
  const group = new THREE.Group(), material = townMaterial(shared), end = town.ended ?? FAR_FUTURE;
  for (const kind of Object.keys(ROOFS) as BuildingKind[]) {
    const lots = plan.buildings.filter((b) => b.kind === kind);
    if (lots.length > 0) group.add(instances(shapeOf(kind), lots, ground, end, material));
  }
  const solids = [
    ...plan.streets.map((s) => ribbon(s.points, s.width, s.year, end, ground, 0.12, 0xb9a583)),
    ...plan.walls.flatMap((w) => wallParts(w.points, w.gates, w.year, ground)),
    ...plan.bridges.map((b) => bridge(b.from, b.to, b.width, b.year, ground)),
    ...plan.monuments.map((m) => monument(m.kind, m.size).rotateY(m.angle).translate(m.x, ground(m.x, m.y), -m.y)).map((g, i) => dated(g, plan.monuments[i]!.year, FAR_FUTURE)),
  ];
  if (solids.length > 0) group.add(new THREE.Mesh(mergeGeometries(solids), townMaterial(shared, false)));
  for (const mesh of group.children) mesh.frustumCulled = false;
  return group;
}

export function disposeTown(group: THREE.Group): void {
  for (const child of group.children as THREE.Mesh[]) { child.geometry.dispose(); (child.material as THREE.Material).dispose(); }
}

function instances(shape: THREE.BufferGeometry, lots: Building[], ground: LocalHeight, end: number, material: THREE.Material): THREE.Mesh {
  const n = lots.length, place = new Float32Array(n * 4), size = new Float32Array(n * 4), roof = new Float32Array(n * 3), wall = new Float32Array(n * 3), life = new Float32Array(n * 2);
  const colour = new THREE.Color();
  lots.forEach((b, i) => {
    place.set([b.x, ground(b.x, b.y), -b.y, b.angle], i * 4);
    size.set([b.width, b.height, b.depth, b.shade], i * 4);
    colour.setHex(ROOFS[b.kind][Math.floor(b.shade * 97) % ROOFS[b.kind].length]!).multiplyScalar(0.85 + 0.3 * ((b.shade * 13) % 1)).toArray(roof, i * 3);
    colour.setHex(b.kind === "hut" ? 0x9c8460 : WALLS[Math.floor(b.shade * 53) % WALLS.length]!).toArray(wall, i * 3);
    life.set([b.year, end], i * 2);
  });
  const g = new THREE.InstancedBufferGeometry();
  g.index = shape.index;
  for (const name of ["position", "normal", "roof"]) g.setAttribute(name, shape.getAttribute(name));
  for (const [name, array, width] of [["aPlace", place, 4], ["aSize", size, 4], ["aRoof", roof, 3], ["aWall", wall, 3], ["aLife", life, 2]] as const) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(array, width));
  }
  g.instanceCount = n;
  return new THREE.Mesh(g, material);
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
  return tag([[body, 0], [roof, 1]]);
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
function ribbon(points: [number, number][], width: number, year: number, end: number, ground: LocalHeight, lift: number, hex: number): THREE.BufferGeometry {
  const p: number[] = [], index: number[] = [];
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

function wallParts(points: [number, number][], gates: number[], year: number, ground: LocalHeight): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [], stone = 0x9d9384;
  points.forEach(([x, y], i) => {
    const [bx, by] = points[(i + 1) % points.length]!, length = Math.hypot(bx - x, by - y), angle = Math.atan2(by - y, bx - x);
    const gate = gates.includes(i), base = Math.min(ground(x, y), ground(bx, by));
    if (!gate && !gates.includes((i + 1) % points.length)) {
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

function bridge(from: [number, number], to: [number, number], width: number, year: number, ground: LocalHeight): THREE.BufferGeometry {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]), angle = Math.atan2(to[1] - from[1], to[0] - from[0]), deck = Math.max(ground(...from), ground(...to)) + 0.6;
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(length + 6, 1.2, width + 1.4)], piers = Math.max(1, Math.round(length / 14) - 1);
  for (const side of [-1, 1]) parts.push(new THREE.BoxGeometry(length + 6, 1.1, 0.5).translate(0, 1.1, (side * (width + 0.9)) / 2));
  for (let i = 1; i <= piers; i++) parts.push(new THREE.BoxGeometry(2.6, 12, width + 2.6).translate(-length / 2 + (i * length) / (piers + 1), -6, 0));
  return dated(mergeGeometries(parts).rotateY(angle).translate((from[0] + to[0]) / 2, deck, -(from[1] + to[1]) / 2), year, FAR_FUTURE, 0xb8ab95);
}

function monument(kind: TownPlan["monuments"][number]["kind"], s: number): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  const column = (x: number, z: number, h: number, y: number) => new THREE.CylinderGeometry(s * 0.028, s * 0.034, h, 10).translate(x, y + h / 2, z);
  const parts: THREE.BufferGeometry[] = [];
  if (kind === "temple") {
    for (let i = 0; i < 4; i++) parts.push(box(s * (1.1 - i * 0.05), 1, s * (0.8 - i * 0.05), 0, i));
    for (let i = 0; i < 8; i++) for (const z of [-1, 1]) parts.push(column(-s * 0.42 + (i * s * 0.84) / 7, z * s * 0.27, s * 0.36, 4));
    for (let j = 1; j < 4; j++) for (const x of [-1, 1]) parts.push(column(x * s * 0.42, -s * 0.27 + (j * s * 0.54) / 4, s * 0.36, 4));
    const roof = new THREE.CylinderGeometry(s * 0.36, s * 0.36, s * 0.94, 3).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.38, 1).translate(0, 4 + s * 0.36 + s * 0.13, 0);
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

/** Lit by the shared sun and sky. Buildings rise out of the ground in their year and crumble once the town is deserted. */
function townMaterial(shared: TownUniforms, instanced = true): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: shared as unknown as Record<string, THREE.IUniform>, defines: instanced ? { INSTANCED: "" } : {},
    side: instanced ? THREE.FrontSide : THREE.DoubleSide, polygonOffset: !instanced, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uYear;
      attribute vec2 aLife;
      attribute vec3 aWall;
      #ifdef INSTANCED
        attribute vec4 aPlace, aSize; attribute vec3 aRoof; attribute float roof;
      #endif
      varying vec3 vColour, vNormal, vLocal; varying float vRoof, vSeed, vSize;
      void main() {
        float built = clamp((uYear - aLife.x) / 12.0 + 0.001, 0.0, 1.0), decay = clamp((uYear - aLife.y) / 250.0, 0.0, 1.0);
        vec3 p = position, n = normal;
        vRoof = 0.0; vSeed = 0.0; vSize = 1.0; vColour = aWall; vLocal = position;
        #ifdef INSTANCED
          float standing = built * mix(1.0, 0.16 + 0.3 * fract(aSize.w * 37.0), decay);
          vRoof = roof; vSeed = aSize.w; vSize = aSize.x;
          vColour = mix(aWall, mix(aRoof, aWall, step(0.05, decay)), roof);
          float flatRoof = mix(p.y, min(p.y, 1.0), smoothstep(0.0, 0.3, decay));
          p = vec3(p.x * aSize.x, (flatRoof < 0.0 ? flatRoof * 3.0 : flatRoof * aSize.y * standing), p.z * aSize.z);
          vLocal = vec3(position.x * aSize.x, p.y, position.z * aSize.z);
          n = normalize(n / vec3(aSize.x, aSize.y, aSize.z));
          float c = cos(aPlace.w), s = sin(aPlace.w);
          p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z) + aPlace.xyz;
          n = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
        #endif
        vNormal = n;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        if (built <= 0.001 + 0.0005 || decay >= 1.0 && aLife.y < 0.0 && false) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uSun, uSunColour, uSkyColour; uniform float uNight;
      varying vec3 vColour, vNormal, vLocal; varying float vRoof, vSeed, vSize;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal), colour = vColour, glow = vec3(0.0);
        #ifdef INSTANCED
          float across = abs(vNormal.y) > 0.5 ? 0.0 : (abs(vLocal.x) > vSize * 0.495 ? vLocal.z : vLocal.x);
          if (vRoof < 0.5) {
            vec2 pane = vec2(across / 2.6 + 0.5, (vLocal.y - 0.5) / 2.9), id = floor(pane), f = fract(pane);
            float window = step(0.36, f.x) * step(f.x, 0.64) * step(0.34, f.y) * step(f.y, 0.74) * step(0.0, vLocal.y - 0.4);
            float lit = step(0.45, fract(sin(dot(id, vec2(12.9, 78.2)) + vSeed * 431.0) * 43758.5));
            colour = mix(colour, vec3(0.13, 0.11, 0.1), window);
            glow = vec3(1.0, 0.56, 0.2) * window * lit * uNight * 1.6;
            colour *= 0.72 + 0.28 * smoothstep(0.0, 2.5, vLocal.y);
          } else colour *= 0.9 + 0.1 * sin(vLocal.x * 9.0);
        #endif
        float sun = max(0.0, dot(n, uSun)), sky = 0.55 + 0.45 * n.y;
        gl_FragColor = vec4(colour * (uSunColour * sun + uSkyColour * sky) + glow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
