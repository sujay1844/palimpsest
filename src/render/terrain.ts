import {
  DataArrayTexture, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, NearestFilter, RGFormat, RGBAFormat,
  RGBAIntegerFormat, ShaderMaterial, Sphere, UnsignedByteType, UnsignedIntType, Uint32BufferAttribute, Float32BufferAttribute, Vector3, type Frustum, type WebGLRenderer,
} from "three";
import type { Crew } from "../worker/crew";
import type { Uniforms } from "./atmosphere";
import { patchSize } from "./cube";
import { MASK, PLOTS, QUADS, TEXELS_PER_VERTEX, VERTS, vertexSpacing, type PatchData, type PatchKey } from "./patch";
import { RADIUS } from "./relief";
import { TERRAIN_FRAG, TERRAIN_VERT } from "./shaders/terrain";

/** Where the eye is, in planet space and metres. */
export interface Eye { x: number; y: number; z: number; altitude: number }

const DEEPEST = 15, OPEN_SEA_LEVEL = 7, MAX_LAYERS = 1200, UPLOADS_PER_FRAME = 10, FADE_MS = 350;
/** Largest a quad may look, in pixels, before its patch splits; and how late in its range a patch starts melting into its parent. */
const QUAD_PIXELS = 3.6, MELT_FROM = 0.8;
/** Patches out of view are kept ready, but only at this share of the usual range. */
const UNSEEN = 0.35;

interface Node extends PatchKey {
  key: number;
  data: PatchData;
  layer: number;
  seen: number;
  splitAt: number;
  splitFrame: number;
}

const keyOf = (face: number, level: number, i: number, j: number) => ((level * 8 + face) * 2 ** 20 + i) * 2 ** 20 + j;

/** A quadtree of patches over the six faces of a cube, all drawn in one call from texture arrays. */
export class Terrain {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Patches still missing from what the last update wanted to show. */
  missing = 0;
  drawn = 0;
  private readonly nodes = new Map<number, Node>();
  private readonly coming = new Set<number>();
  private readonly arrived: { key: PatchKey; data: PatchData }[] = [];
  private readonly free: number[];
  private readonly vertices: DataArrayTexture;
  private readonly masks: DataArrayTexture;
  private readonly plots: DataArrayTexture;
  private readonly blank = new Uint8Array(MASK * MASK * 4);
  private readonly origin: InstancedBufferAttribute;
  private readonly info: InstancedBufferAttribute;
  private readonly skirt: InstancedBufferAttribute;
  private frame = 0;
  private wanted: { at: PatchKey; need: number }[] = [];
  private visible: { node: Node; near: number; melt: number }[] = [];
  private readonly sphere = new Sphere();

  constructor(private readonly renderer: WebGLRenderer, private readonly crew: Crew, uniforms: Uniforms) {
    const gl = renderer.getContext() as WebGL2RenderingContext, layers = Math.min(MAX_LAYERS, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS));
    this.free = Array.from({ length: layers }, (_, k) => layers - 1 - k);
    this.vertices = new DataArrayTexture(null, VERTS * TEXELS_PER_VERTEX, VERTS, layers);
    Object.assign(this.vertices, { format: RGBAIntegerFormat, type: UnsignedIntType, internalFormat: "RGBA32UI", minFilter: NearestFilter, magFilter: NearestFilter });
    this.masks = new DataArrayTexture(null, MASK, MASK, layers);
    Object.assign(this.masks, { format: RGBAFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter });
    this.plots = new DataArrayTexture(null, PLOTS, PLOTS, layers);
    Object.assign(this.plots, { format: RGFormat, type: UnsignedByteType, minFilter: NearestFilter, magFilter: NearestFilter, unpackAlignment: 1 });
    for (const t of [this.vertices, this.masks, this.plots]) {
      t.source.dataReady = false;
      t.needsUpdate = true;
      renderer.initTexture(t);
    }
    this.origin = new InstancedBufferAttribute(new Float32Array(layers * 3), 3).setUsage(DynamicDrawUsage);
    this.info = new InstancedBufferAttribute(new Float32Array(layers * 4), 4).setUsage(DynamicDrawUsage);
    this.skirt = new InstancedBufferAttribute(new Float32Array(layers), 1).setUsage(DynamicDrawUsage);
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG,
      uniforms: { ...uniforms, uVertices: { value: this.vertices }, uMasks: { value: this.masks }, uPlots: { value: this.plots } },
    });
    this.mesh = new Mesh(this.sheet(), material);
    this.mesh.frustumCulled = false;
  }

  /** Load the six faces of the cube, without which there is nothing to show. */
  async begin(): Promise<void> {
    const roots = Array.from({ length: 6 }, (_, face): PatchKey => ({ face, level: 0, i: 0, j: 0 }));
    const built = await Promise.all(roots.map((r) => this.crew.run("patch", r)));
    built.forEach((data, k) => this.accept(roots[k]!, data));
  }

  get idle(): boolean { return this.missing === 0 && this.coming.size === 0 && this.arrived.length === 0; }

  update(eye: Eye, frustum: Frustum, pixelsPerRadian: number, now: number, hurry = false): void {
    this.frame++;
    for (let n = hurry ? Infinity : UPLOADS_PER_FRAME; n > 0 && this.arrived.length; n--) {
      const { key, data } = this.arrived.shift()!;
      this.accept(key, data);
    }
    this.wanted = []; this.visible = []; this.missing = 0;
    const reach = Math.max(5.2, pixelsPerRadian / (QUADS * QUAD_PIXELS));
    for (let face = 0; face < 6; face++) this.visit(this.nodes.get(keyOf(face, 0, 0, 0))!, eye, frustum, reach, hurry ? -1e9 : now, 0, true);
    this.visible.sort((a, b) => a.near - b.near);
    this.visible.forEach(({ node: { data: { centre: c }, layer, level }, melt }, k) => {
      const end = level === 0 ? 1e12 : reach * patchSize(level);
      this.origin.setXYZ(k, c[0] - eye.x, c[1] - eye.y, c[2] - eye.z);
      this.info.setXYZW(k, layer, end * MELT_FROM, end, melt);
      this.skirt.setX(k, vertexSpacing(level) * 0.8 + 0.5);
    });
    const count = (this.mesh.geometry.instanceCount = this.drawn = this.visible.length);
    for (const a of [this.origin, this.info, this.skirt]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * a.itemSize);
      a.needsUpdate = true;
    }
    this.wanted.sort((a, b) => b.need - a.need);
    const room = this.free.length + [...this.nodes.values()].filter((n) => n.seen < this.frame).length;
    for (const { at } of this.wanted) {
      if (this.crew.free <= 0 || this.coming.size >= room) break;
      this.fetch(at);
    }
  }

  /** Draws a node, or its four children once they are all loaded. */
  private visit(node: Node, eye: Eye, frustum: Frustum, reach: number, now: number, melt: number, inView: boolean): void {
    const { data, level, face, i, j } = node, { centre: c } = data;
    node.seen = this.frame;
    const x = c[0] - eye.x, y = c[1] - eye.y, z = c[2] - eye.z, near = Math.max(0, Math.sqrt(x * x + y * y + z * z) - data.radius);
    const top = Math.max(0, data.high) + 50, up = Math.max(2, eye.altitude);
    if (level > 1 && near > Math.sqrt(up * (2 * RADIUS + up)) + Math.sqrt(top * (2 * RADIUS + top))) return;
    if (inView) { this.sphere.center.set(x, y, z); this.sphere.radius = data.radius + vertexSpacing(level); inView = frustum.intersectsSphere(this.sphere); }
    const splits = level < DEEPEST && near < reach * (inView ? 1 : UNSEEN) * patchSize(level + 1) && !(data.open && level >= OPEN_SEA_LEVEL);
    if (splits) {
      const parts = [0, 1, 2, 3].map((k): PatchKey => ({ face, level: level + 1, i: i * 2 + (k & 1), j: j * 2 + (k >> 1) }));
      const kids = parts.map((p) => this.nodes.get(keyOf(p.face, p.level, p.i, p.j)));
      if (kids.every((k) => k !== undefined)) {
        if (node.splitFrame !== this.frame - 1) node.splitAt = now;
        node.splitFrame = this.frame;
        const fade = Math.max(0, 1 - (now - node.splitAt) / FADE_MS);
        for (const kid of kids) this.visit(kid, eye, frustum, reach, now, now < 0 ? 0 : fade, inView);
        return;
      }
      kids.forEach((k, n) => {
        if (k) { k.seen = this.frame; return; }
        if (inView) this.missing++;
        const at = parts[n]!;
        if (!this.coming.has(keyOf(at.face, at.level, at.i, at.j))) this.wanted.push({ at, need: (patchSize(level) / (near + patchSize(level))) * (inView ? 1 : 0.12) });
      });
    }
    if (inView) this.visible.push({ node, near, melt });
  }

  private fetch(at: PatchKey): void {
    const key = keyOf(at.face, at.level, at.i, at.j);
    this.coming.add(key);
    void this.crew.run("patch", at).then((data) => this.arrived.push({ key: at, data }));
  }

  private accept(at: PatchKey, data: PatchData): void {
    const key = keyOf(at.face, at.level, at.i, at.j), layer = this.free.pop() ?? this.evict();
    this.coming.delete(key);
    if (layer === undefined) return;
    this.upload(this.vertices, layer, data.vertices);
    this.upload(this.masks, layer, data.mask ?? this.blank);
    this.upload(this.plots, layer, data.plots ?? this.blank.subarray(0, PLOTS * PLOTS * 2));
    // The GPU has its copy now; keep only what the quadtree reads.
    this.nodes.set(key, { ...at, key, layer, data: { ...data, vertices: new Uint32Array(0), mask: null, plots: null }, seen: this.frame, splitAt: 0, splitFrame: -2 });
  }

  private evict(): number | undefined {
    let oldest: Node | undefined;
    for (const node of this.nodes.values()) if (node.level > 0 && node.seen < this.frame - 1 && node.seen < (oldest?.seen ?? Infinity)) oldest = node;
    if (!oldest) return undefined;
    this.nodes.delete(oldest.key);
    return oldest.layer;
  }

  private upload(texture: DataArrayTexture, layer: number, data: Uint32Array | Uint8Array): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext, { width, height } = texture.image, handle = (this.renderer.properties.get(texture) as { __webglTexture: WebGLTexture }).__webglTexture;
    const words = data instanceof Uint32Array;
    this.renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, handle);
    this.renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    this.renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.renderer.state.pixelStorei(gl.UNPACK_ALIGNMENT, words ? 4 : 1);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, width, height, 1, words ? gl.RGBA_INTEGER : texture === this.plots ? gl.RG : gl.RGBA, words ? gl.UNSIGNED_INT : gl.UNSIGNED_BYTE, data);
  }

  /** The grid every patch shares: x and y are vertex numbers and z marks the skirt that hides hairline gaps. */
  private sheet(): InstancedBufferGeometry {
    const at: number[] = [], index: number[] = [], rim: [number, number][] = [];
    for (let r = 0; r < VERTS; r++) for (let c = 0; c < VERTS; c++) at.push(c, r, 0);
    for (let r = 0; r < QUADS; r++) for (let c = 0; c < QUADS; c++) {
      const v = r * VERTS + c;
      index.push(v, v + 1, v + VERTS + 1, v, v + VERTS + 1, v + VERTS);
    }
    for (let k = 0; k < QUADS; k++) rim.push([k, 0]);
    for (let k = 0; k < QUADS; k++) rim.push([QUADS, k]);
    for (let k = QUADS; k > 0; k--) rim.push([k, QUADS]);
    for (let k = QUADS; k > 0; k--) rim.push([0, k]);
    const first = VERTS * VERTS;
    rim.forEach(([c, r], k) => {
      at.push(c, r, 1);
      const [nc, nr] = rim[(k + 1) % rim.length]!, a = r * VERTS + c, b = nr * VERTS + nc, below = first + k, next = first + ((k + 1) % rim.length);
      index.push(a, below, next, a, next, b);
    });
    const sheet = new InstancedBufferGeometry();
    sheet.setAttribute("position", new Float32BufferAttribute(at, 3));
    sheet.setIndex(new Uint32BufferAttribute(index, 1));
    sheet.setAttribute("iOrigin", this.origin);
    sheet.setAttribute("iInfo", this.info);
    sheet.setAttribute("iSkirt", this.skirt);
    sheet.boundingSphere = new Sphere(new Vector3(), Infinity);
    return sheet;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.vertices.dispose();
    this.masks.dispose();
    this.plots.dispose();
  }
}
