import {
  BufferGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, FrontSide, Float32BufferAttribute, GLSL3, Group, IcosahedronGeometry, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InterleavedBufferAttribute, Mesh, OctahedronGeometry, ShaderMaterial, Sphere, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Crew } from "../worker/crew";
import type { Uniforms } from "./atmosphere";
import { faceOf, patchSize, toFace } from "./cube";
import { FLOATS_PER_TREE, GROVE_LEVEL, KINDS, MEADOW_LEVEL, type Grove } from "./grove";
import type { PatchKey } from "./patch";
import { PLANT_FRAG, PLANT_VERT } from "./shaders/plants";
import type { Eye } from "./terrain";
import { along, length, type Vec } from "./vec";

/** `reach` is where the last plants vanish, `dense` where thinning begins, `fine` where the detailed shapes give way; all in metres. */
interface Tier { level: number; reach: number; dense: number; fine: number }
interface Tile { grove: Grove; tier: number; meshes: { mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>; kind: number; count: number; detail: number }[]; seen: number; shown: boolean }

const TIERS: Tier[] = [{ level: GROVE_LEVEL, reach: 6200, dense: 700, fine: 170 }, { level: MEADOW_LEVEL, reach: 80, dense: 24, fine: 1e9 }];
const CLOSE_UP = 100, MAX_CLOSE = 3000, REGATHER = 6;
const BARK = [0.09, 0.065, 0.045];

/** Trees, scrub and grass around the camera, planted by the ground crew one tile at a time. */
export class Vegetation {
  readonly group = new Group();
  private readonly tiles = new Map<string, Tile>();
  private readonly coming = new Set<string>();
  private readonly clearings = new Set<{ spot: Vec; radius: number; bare: number }>();
  private readonly shapes = KINDS.map((k) => ([0, 1, 2] as const).map((detail) => shapeOf(k, detail)));
  private readonly close: { mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>; buffer: InstancedInterleavedBuffer }[];
  private gathered: { at: Eye; tiles: number } | null = null;
  private raised = 0;
  private readonly dense = TIERS.map((t) => ({ value: t.dense }));
  private readonly materials: ShaderMaterial[][];
  private frame = 0;
  private wanting = 0;

  constructor(private readonly crew: Crew, uniforms: Uniforms) {
    this.materials = TIERS.map((tier, t) => KINDS.map((kind) => new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, side: kind === "grass" ? DoubleSide : FrontSide,
      uniforms: { ...uniforms, uReach: { value: tier.reach }, uDense: this.dense[t]!, uSway: { value: kind === "grass" ? 0.22 : 0.012 }, uLeafy: { value: kind === "grass" ? 0 : 1 }, uCloseUp: { value: kind === "grass" ? 0 : -CLOSE_UP } },
    })));
    this.close = KINDS.filter((k) => k !== "grass").map((kind, k) => {
      const buffer = new InstancedInterleavedBuffer(new Float32Array(MAX_CLOSE * FLOATS_PER_TREE), FLOATS_PER_TREE).setUsage(DynamicDrawUsage), geometry = instances(buffer), shape = shapeOf(kind, 3);
      for (const name of SHAPE) geometry.setAttribute(name, shape.getAttribute(name)!);
      const { uniforms: far } = this.materials[0]![k]!;
      const mesh = new Mesh(geometry, new ShaderMaterial({ glslVersion: GLSL3, vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, side: DoubleSide, uniforms: { ...far, uCloseUp: { value: CLOSE_UP } } }));
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { mesh, buffer };
    });
  }

  /** Sets out what casts shadows: detailed trees into the near map, simple ones into the far one, and grass into neither. */
  cast(which: "near" | "far"): void {
    this.close.forEach(({ mesh }) => { mesh.visible = which === "near"; });
    this.tiles.forEach((tile) => tile.meshes.forEach(({ mesh }) => { mesh.visible = which === "far" && tile.tier === 0 && tile.shown; }));
  }

  /** Puts everything back for the picture itself. */
  uncast(aboveGround: number): void {
    this.close.forEach(({ mesh }) => { mesh.visible = aboveGround < CLOSE_UP; });
    this.tiles.forEach((tile) => tile.meshes.forEach(({ mesh }) => { mesh.visible = tile.shown; }));
  }

  /** Keeps a disc of ground, in metres around a planet-space spot, free of trees, and a smaller one free of grass too. Returns a way to let them grow back. */
  clear(spot: Vec, radius: number, bare: number): () => void {
    const clearing = { spot, radius, bare }, replant = () => this.tiles.forEach((tile, key) => { if (length(along(tile.grove.centre, spot, -1)) < tile.grove.radius + (tile.tier === 0 ? radius : bare)) this.fell(key, tile); });
    this.clearings.add(clearing);
    replant();
    return () => { if (this.clearings.delete(clearing)) replant(); };
  }

  private thin({ centre, radius, kinds }: Grove, tier: number): Grove {
    const near = [...this.clearings].map((c) => ({ spot: c.spot, radius: tier === 0 ? c.radius : c.bare })).filter((c) => length(along(centre, c.spot, -1)) < radius + c.radius).map((c) => ({ at: along(c.spot, centre, -1), radius: c.radius }));
    if (near.length === 0) return { centre, radius, kinds };
    const stands = (d: Float32Array, i: number) => near.every(({ at, radius: r }) => Math.hypot(d[i]! - at[0], d[i + 1]! - at[1], d[i + 2]! - at[2]) > r * (0.85 + 0.3 * d[i + 4]!));
    return { centre, radius, kinds: kinds.map((d) => Float32Array.from(Array.from({ length: d.length / FLOATS_PER_TREE }, (_, k) => k * FLOATS_PER_TREE).filter((i) => stands(d, i)).flatMap((i) => [...d.subarray(i, i + FLOATS_PER_TREE)]))) };
  }

  get idle(): boolean { return this.wanting === 0 && this.coming.size === 0; }

  update(eye: Eye, aboveGround: number): void {
    this.frame++;
    this.wanting = 0;
    // From higher up the ground shows between the trees, so more of them have to stand.
    this.dense[0]!.value = TIERS[0]!.dense + 0.8 * Math.max(0, aboveGround);
    TIERS.forEach((tier, t) => { if (aboveGround < tier.reach) this.surround(tier, t, eye); });
    this.gather(eye, aboveGround);
    for (const [key, tile] of this.tiles) {
      if (tile.seen === this.frame) continue;
      tile.shown = false;
      tile.meshes.forEach((m) => { m.mesh.visible = false; });
      if (tile.seen < this.frame - 600) this.fell(key, tile);
    }
  }

  /** Collects the trees nearest the camera, to be drawn leaf by leaf. */
  private gather(eye: Eye, aboveGround: number): void {
    const on = aboveGround < CLOSE_UP, last = this.gathered;
    this.close.forEach(({ mesh }) => { mesh.visible = on; });
    if (!on) return;
    if (!last || last.tiles !== this.raised || Math.hypot(eye.x - last.at.x, eye.y - last.at.y, eye.z - last.at.z) > REGATHER) {
      const counts = this.close.map(() => 0);
      for (const tile of this.tiles.values()) {
        const [cx, cy, cz] = tile.grove.centre, dx = cx - eye.x, dy = cy - eye.y, dz = cz - eye.z;
        if (tile.tier !== 0 || Math.hypot(dx, dy, dz) > tile.grove.radius + CLOSE_UP + REGATHER) continue;
        tile.grove.kinds.forEach((from, k) => {
          const to = this.close[k]?.buffer.array;
          if (!to) return;
          for (let i = 0; i < from.length && counts[k]! < MAX_CLOSE; i += FLOATS_PER_TREE) {
            const x = from[i]! + dx, y = from[i + 1]! + dy, z = from[i + 2]! + dz;
            if (x * x + y * y + z * z > (CLOSE_UP + REGATHER) ** 2) continue;
            const o = counts[k]!++ * FLOATS_PER_TREE;
            for (let f = 0; f < FLOATS_PER_TREE; f++) to[o + f] = from[i + f]!;
            to[o] = x; to[o + 1] = y; to[o + 2] = z;
          }
        });
      }
      this.close.forEach(({ mesh, buffer }, k) => {
        mesh.geometry.instanceCount = counts[k]!;
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, counts[k]! * FLOATS_PER_TREE);
        buffer.needsUpdate = true;
      });
      this.gathered = { at: { ...eye }, tiles: this.raised };
    }
    const { at } = this.gathered!;
    this.close.forEach(({ mesh }) => mesh.position.set(at.x - eye.x, at.y - eye.y, at.z - eye.z));
  }

  private surround(tier: Tier, t: number, eye: Eye): void {
    const r = Math.hypot(eye.x, eye.y, eye.z), size = patchSize(tier.level), n = 2 ** tier.level, wide = Math.ceil(tier.reach / size) + 1, home = faceOf(eye.x, eye.y, eye.z);
    const wanted: { key: string; at: PatchKey; far: number }[] = [];
    for (let face = 0; face < 6; face++) {
      const [u, v] = toFace(face, eye.x / r, eye.y / r, eye.z / r);
      if (Math.abs(u) > 1.05 || Math.abs(v) > 1.05) continue;
      const ci = Math.floor(((u + 1) / 2) * n), cj = Math.floor(((v + 1) / 2) * n);
      for (let j = Math.max(0, cj - wide); j <= Math.min(n - 1, cj + wide); j++) for (let i = Math.max(0, ci - wide); i <= Math.min(n - 1, ci + wide); i++) {
        const rough = Math.hypot(i - ci, j - cj) * size;
        if (rough > tier.reach + size * 1.5) continue;
        const key = `${t}/${face}/${i}/${j}`, tile = this.tiles.get(key);
        if (tile) { this.show(tile, tier, t, eye); continue; }
        this.wanting++;
        if (!this.coming.has(key)) wanted.push({ key, at: { face, level: tier.level, i, j }, far: rough + (face === home ? 0 : size) });
      }
    }
    wanted.sort((a, b) => a.far - b.far);
    for (const { key, at } of wanted) {
      // Leave hands free for the ground itself, which matters more than what grows on it.
      if (this.crew.free <= 3) return;
      this.coming.add(key);
      void this.crew.run("grove", at).then((grove) => { this.coming.delete(key); this.tiles.set(key, this.raise(grove, t)); });
    }
  }

  private raise(planted: Grove, t: number): Tile {
    const grove = this.thin(planted, t);
    const meshes = grove.kinds.flatMap((data, kind) => {
      if (data.length === 0) return [];
      const geometry = instances(new InstancedInterleavedBuffer(data, FLOATS_PER_TREE));
      geometry.boundingSphere = new Sphere(new Vector3(), grove.radius);
      const mesh = new Mesh(geometry, this.materials[t]![kind]!), part = { mesh, kind, count: data.length / FLOATS_PER_TREE, detail: -1 };
      this.shape(part, 0);
      this.group.add(mesh);
      return [part];
    });
    this.raised++;
    return { grove, tier: t, meshes, seen: 0, shown: false };
  }

  private shape(part: Tile["meshes"][number], detail: number): void {
    if (part.detail === detail) return;
    const from = this.shapes[part.kind]![detail]!, { geometry } = part.mesh;
    for (const name of SHAPE) geometry.setAttribute(name, from.getAttribute(name)!);
    geometry.setIndex(from.getIndex());
    part.detail = detail;
  }

  private show(tile: Tile, tier: Tier, t: number, eye: Eye): void {
    tile.seen = this.frame;
    const { centre: c, radius } = tile.grove, x = c[0] - eye.x, y = c[1] - eye.y, z = c[2] - eye.z, near = Math.max(1, Math.hypot(x, y, z) - radius);
    const keep = Math.min(1, (this.dense[t]!.value / near) ** 2);
    tile.shown = near < tier.reach;
    for (const part of tile.meshes) {
      const count = Math.min(part.count, Math.ceil(part.count * keep * 1.14) + 1);
      part.mesh.visible = tile.shown;
      part.mesh.position.set(x, y, z);
      part.mesh.geometry.instanceCount = count;
      this.shape(part, near < tier.fine || t === 1 ? 2 : near < 5 * tier.fine ? 1 : 0);
    }
  }

  private fell(key: string, tile: Tile): void {
    tile.meshes.forEach(({ mesh }) => { this.group.remove(mesh); mesh.geometry.dispose(); });
    this.tiles.delete(key);
  }

  dispose(): void {
    this.tiles.forEach((tile, key) => this.fell(key, tile));
    this.materials.flat().forEach((m) => m.dispose());
    this.close.forEach(({ mesh }) => { mesh.geometry.dispose(); mesh.material.dispose(); });
    this.shapes.flat().forEach((s) => s.dispose());
  }
}

const SHAPE = ["position", "normal", "tint", "card"] as const;

function instances(buffer: InstancedInterleavedBuffer): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("iPlace", new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute("iLook", new InterleavedBufferAttribute(buffer, 4, 4));
  return geometry;
}

/** A deterministic wobble, so crowns look grown rather than turned on a lathe. */
const wobble = (x: number, y: number, z: number) => Math.sin(x * 9.1 + y * 4.7) * Math.sin(y * 8.3 + z * 5.9) * Math.sin(z * 10.7 + x * 3.1);

function painted(geometry: BufferGeometry, tint: readonly number[], shape?: (v: Vector3) => void): BufferGeometry {
  const at = geometry.getAttribute("position"), v = new Vector3();
  if (shape) for (let i = 0; i < at.count; i++) { shape(v.fromBufferAttribute(at, i)); at.setXYZ(i, v.x, v.y, v.z); }
  geometry.deleteAttribute("uv");
  geometry.setAttribute("tint", new Float32BufferAttribute(Array.from({ length: at.count }, () => tint).flat(), 3));
  geometry.setAttribute("card", new Float32BufferAttribute(new Float32Array(at.count * 3), 3));
  return geometry.index ? geometry.toNonIndexed() : geometry;
}

/** Leaves catch light as one rounded mass, so normals point away from the middle of the crown. */
function blob(x: number, y: number, z: number, rx: number, ry: number, tint: readonly number[], detail: number): BufferGeometry {
  const ball = painted(new IcosahedronGeometry(1, detail), tint, (v) => { v.multiplyScalar(1 + 0.22 * wobble(v.x + x * 7, v.y, v.z + z * 5)); });
  const at = ball.getAttribute("position"), normal: number[] = [], n = new Vector3();
  for (let i = 0; i < at.count; i++) {
    n.fromBufferAttribute(at, i).normalize();
    normal.push(n.x, n.y * 0.8 + 0.2, n.z);
    at.setXYZ(i, at.getX(i) * rx + x, at.getY(i) * ry + y, at.getZ(i) * rx + z);
  }
  ball.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  return ball;
}

/** Eight faces, for trees a few pixels tall. */
function speck(y: number, rx: number, ry: number, tint: readonly number[]): BufferGeometry {
  return painted(new OctahedronGeometry(1).scale(rx, ry, rx).translate(0, y, 0), tint);
}

function trunk(height: number, width: number, sides: number, taper = 0.6): BufferGeometry {
  return painted(new CylinderGeometry(width * taper, width, height, sides, 1, true).translate(0, height / 2, 0), BARK);
}

function skirtOfNeedles(low: number, high: number, width: number, sides: number, tint: readonly number[]): BufferGeometry {
  const cone = painted(new CylinderGeometry(0, width, high - low, sides, 1, true).translate(0, (low + high) / 2, 0), tint, (v) => {
    if (v.y > low + 1e-3) return;
    const k = 1 + 0.25 * wobble(v.x * 9, low * 20, v.z * 9);
    v.x *= k; v.z *= k; v.y -= 0.02 * (k - 1);
  }), at = cone.getAttribute("position"), normal: number[] = [];
  for (let i = 0; i < at.count; i++) { const l = Math.hypot(at.getX(i), at.getZ(i)) || 1; normal.push((at.getX(i) / l) * 0.8, 0.6, (at.getZ(i) / l) * 0.8); }
  cone.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  return cone;
}

type Card = { at: Vector3; across: Vector3; along: Vector3; normal: Vector3; shade: number };

/** Flat sprays of foliage; the shader cuts leaves (kind 1) or needles (kind 2) out of them. */
function sprays(cards: Card[], tint: readonly number[], kind: 1 | 2): BufferGeometry {
  const position: number[] = [], normal: number[] = [], tints: number[] = [], card: number[] = [];
  cards.forEach(({ at, across, along, normal: n, shade }, k) => { for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
    position.push(at.x + along.x * u + across.x * v, at.y + along.y * u + across.y * v, at.z + along.z * u + across.z * v);
    normal.push(n.x, n.y, n.z);
    tints.push(tint[0]! * shade, tint[1]! * shade, tint[2]! * shade);
    // The fraction tells the cards apart.
    card.push(u, v, kind + (k % 29) / 64);
  } });
  const geometry = new BufferGeometry();
  ([["position", position], ["normal", normal], ["tint", tints], ["card", card]] as const).forEach(([name, data]) => geometry.setAttribute(name, new Float32BufferAttribute(data, 3)));
  return geometry;
}

/** Sprays scattered over the outside of a few rounded masses. */
function crown(masses: readonly (readonly [number, number, number, number, number])[], count: number, size: number, tint: readonly number[]): BufferGeometry {
  const cards = masses.flatMap(([x, y, z, rx, ry], m) => Array.from({ length: count }, (_, k): Card => {
    const t = 1 - (2 * (k + 0.5)) / count, a = k * 2.399963 + m, s = Math.sqrt(1 - t * t), out = new Vector3(Math.cos(a) * s, t, Math.sin(a) * s), deep = 0.72 + 0.28 * ((k * 0.618) % 1);
    const across = new Vector3(Math.sin(k * 1.7), Math.cos(k * 2.3), Math.sin(k * 3.1 + 1)).cross(out).normalize(), along = out.clone().cross(across).addScaledVector(out, 0.55 * Math.sin(k * 5.1)).normalize();
    const w = size * (0.75 + 0.5 * ((k * 0.381) % 1));
    return { at: new Vector3(x + out.x * rx * deep, y + out.y * ry * deep, z + out.z * rx * deep), across: across.multiplyScalar(w), along: along.multiplyScalar(w), normal: new Vector3(out.x, out.y * 0.8 + 0.25, out.z).normalize(), shade: 0.55 + 0.6 * (deep - 0.72) / 0.28 * (0.75 + 0.25 * t) };
  }));
  return sprays(cards, tint, 1);
}

/** Whorls of drooping branches, shorter toward the top. */
function boughs(tint: readonly number[]): BufferGeometry {
  const cards: Card[] = [];
  for (let ring = 0; ring < 13; ring++) {
    const up = ring / 13, y = 0.13 + 0.83 * up, reach = 0.2 * (1 - up) ** 0.85 + 0.018, many = ring < 9 ? 7 : 5;
    for (let k = 0; k < many; k++) {
      const a = (k / many) * Math.PI * 2 + ring * 1.3, r = reach * (0.8 + 0.4 * ((k * 0.618 + ring * 0.37) % 1)), out = new Vector3(Math.cos(a), 0, Math.sin(a));
      const along = new Vector3(out.x * r * 0.5, -0.3 * r * (1 - 0.7 * up), out.z * r * 0.5), side = new Vector3(-out.z, 0.35 * (k % 2 ? 1 : -1), out.x).multiplyScalar(0.3 * r + 0.012);
      cards.push({ at: new Vector3(out.x * r * 0.5, y - 0.1 * r, out.z * r * 0.5), along, across: side, normal: new Vector3(out.x * 0.7, 0.7, out.z * 0.7), shade: 0.7 + 0.5 * up });
      cards.push({ at: new Vector3(out.x * r * 0.42, y - 0.16 * r, out.z * r * 0.42), along: along.clone().multiplyScalar(0.8), across: new Vector3(0, 0.26 * r + 0.01, 0), normal: new Vector3(out.x * 0.9, 0.4, out.z * 0.9), shade: 0.55 + 0.4 * up });
    }
  }
  return sprays(cards, tint, 2);
}

/** Unit-height plants, `y` running from the root at 0 to the top at 1, from a mere speck to every spray of leaves. */
function shapeOf(kind: (typeof KINDS)[number], detail: 0 | 1 | 2 | 3): BufferGeometry {
  switch (kind) {
    case "conifer": {
      const tint = [0.046, 0.08, 0.036];
      if (detail === 0) return skirtOfNeedles(0.08, 1, 0.2, 4, tint);
      if (detail === 3) return mergeGeometries([boughs(tint), trunk(0.92, 0.02, 6, 0.1)]);
      const near = detail === 2, tiers = near ? 4 : 2, cones = Array.from({ length: tiers }, (_, k) => {
        const low = 0.08 + (0.74 * k) / tiers;
        return skirtOfNeedles(low, Math.min(1, low + (near ? 0.42 : 0.62)), 0.215 * (1 - k / (tiers + (near ? 0.6 : 1))), near ? 7 : 5, tint);
      });
      return mergeGeometries([...cones, ...(near ? [trunk(0.2, 0.02, 4)] : [])]);
    }
    case "broadleaf": {
      const tint = [0.066, 0.112, 0.032], masses = [[0, 0.7, 0, 0.3, 0.29], [0.2, 0.55, 0.08, 0.23, 0.21], [-0.17, 0.58, 0.13, 0.23, 0.22], [0.01, 0.52, -0.21, 0.23, 0.2]] as const;
      if (detail === 0) return speck(0.6, 0.44, 0.42, tint);
      if (detail === 1) return blob(0, 0.6, 0, 0.42, 0.4, tint, 0);
      if (detail === 3) return mergeGeometries([crown(masses, 84, 0.088, tint), trunk(0.62, 0.03, 7)]);
      return mergeGeometries([...masses.map(([x, y, z, rx, ry]) => blob(x, y, z, rx * 1.05, ry * 1.05, tint, 0)), trunk(0.5, 0.03, 4)]);
    }
    case "palm": {
      const tint = [0.036, 0.088, 0.024], masses = [[0, 0.86, 0, 0.2, 0.14], [0.15, 0.76, 0.08, 0.16, 0.14], [-0.12, 0.78, -0.13, 0.17, 0.15]] as const;
      if (detail === 0) return speck(0.8, 0.3, 0.22, tint);
      if (detail === 1) return blob(0, 0.8, 0, 0.28, 0.2, tint, 0);
      if (detail === 3) return mergeGeometries([crown(masses, 60, 0.07, tint), trunk(0.85, 0.022, 7)]);
      return mergeGeometries([...masses.map(([x, y, z, rx, ry]) => blob(x, y, z, rx, ry, tint, 0)), trunk(0.8, 0.022, 4)]);
    }
    case "scrub": {
      const tint = [0.1, 0.112, 0.045];
      return detail === 0 ? speck(0.42, 0.65, 0.55, tint) : detail === 3 ? crown([[0, 0.42, 0, 0.5, 0.42], [0.42, 0.28, 0.2, 0.34, 0.28]], 46, 0.17, tint) : mergeGeometries([blob(0, 0.42, 0, 0.62, 0.52, tint, 0)]);
    }
    case "grass": {
      const at: number[] = [], normal: number[] = [], tint: number[] = [];
      for (let k = 0; k < 7; k++) {
        const a = k * 2.4, lean = 0.3 + 0.12 * (k % 3), x = Math.cos(a), z = Math.sin(a), rx = x * 0.2, rz = z * 0.2, w = 0.03, h = 0.6 + 0.4 * ((k * 0.37) % 1);
        at.push(rx - z * w, 0, rz + x * w, rx + z * w, 0, rz - x * w, rx + x * lean, h, rz + z * lean);
        for (let v = 0; v < 3; v++) { normal.push(x * 0.3, 0.95, z * 0.3); tint.push(...(v < 2 ? [0.07, 0.088, 0.03] : [0.15, 0.17, 0.06])); }
      }
      const tuft = new BufferGeometry();
      for (const [name, data] of [["position", at], ["normal", normal], ["tint", tint], ["card", new Float32Array(at.length)]] as const) tuft.setAttribute(name, new Float32BufferAttribute(data, 3));
      return tuft;
    }
  }
}
