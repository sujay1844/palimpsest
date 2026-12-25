import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Rng } from "../core/rng";
import type { Building, Street } from "./plan";
import type { Attributes, LocalHeight } from "./scene";
import { FOLK_FRAG, FOLK_VERT, SMOKE_FRAG, SMOKE_VERT } from "./shaders/life";

export interface Crowd { count: number; each: Attributes }

const MOST_FOLK = 5000, STRIDE = 3, MOST_HEARTHS = 700, PUFFS = 6;

/** People on the streets: each paces back and forth along a stretch of three steps, from the year the street was laid until the town ends. */
export function gatherFolk(streets: Street[], population: number, end: number, ground: LocalHeight, seed: string): Crowd {
  const rng = new Rng(`${seed}/folk`), long = streets.filter((s) => s.points.length > STRIDE), count = long.length ? Math.min(MOST_FOLK, Math.ceil(population / 14)) : 0;
  const path = new Float32Array(count * 12), gait = new Float32Array(count * 4), life = new Float32Array(count * 2);
  // Broad streets are busier, and so is the middle of town.
  const pull = long.map((s) => s.width ** 2 * s.points.length / (1 + Math.hypot(...s.points[0]!) / 250)), total = pull.reduce((a, b) => a + b, 0);
  for (let i = 0; i < count; i++) {
    let at = rng.next() * total, k = 0;
    while (k < long.length - 1 && (at -= pull[k]!) > 0) k++;
    const { points, width, year } = long[k]!, from = Math.floor(rng.next() * (points.length - STRIDE));
    for (let j = 0; j <= STRIDE; j++) { const [x, y] = points[from + j]!; path.set([x, ground(x, y) + 0.12, -y], i * 12 + j * 3); }
    gait.set([rng.next(), rng.range(0.9, 1.5), rng.next(), rng.range(-0.4, 0.4) * width], i * 4);
    life.set([year, end], i * 2);
  }
  const corner = (j: number) => ({ array: Float32Array.from({ length: count * 3 }, (_, n) => path[Math.floor(n / 3) * 12 + j * 3 + (n % 3)]!), width: 3 });
  return { count, each: { aA: corner(0), aB: corner(1), aC: corner(2), aD: corner(3), aGait: { array: gait, width: 4 }, aLife: { array: life, width: 2 } } };
}

/** Smoke from a share of the chimneys, as a few puffs each that rise, spread and fade. */
export function lightHearths(buildings: Building[], pitch: number, end: number, ground: LocalHeight): Crowd {
  const some = (lots: Building[]) => { const step = Math.max(1, Math.ceil(lots.length / MOST_HEARTHS)); return lots.filter((_, i) => i % step === 0); };
  const hearths = [...some(buildings.filter((b) => b.kind === "hut")), ...some(buildings.filter((b) => (b.kind === "house" || b.kind === "tenement") && (b.shade * 23) % 1 > 0.3))];
  const count = hearths.length * PUFFS, place = new Float32Array(count * 4), life = new Float32Array(count * 2);
  hearths.forEach((b, i) => {
    const hut = b.kind === "hut", x = hut ? 0 : 0.27 * b.width, z = hut ? 0 : 0.1 * b.depth, c = Math.cos(b.angle), s = Math.sin(b.angle), top = hut ? b.height * 1.8 : b.height * (1 + (b.kind === "tenement" ? 0.22 : 0.62) * pitch) + 0.9;
    for (let k = 0; k < PUFFS; k++) {
      place.set([b.x + c * x + s * z, ground(b.x, b.y) + top, -b.y - s * x + c * z, b.shade + k / PUFFS], (i * PUFFS + k) * 4);
      life.set([b.year, Math.min(end, b.cleared ?? end)], (i * PUFFS + k) * 2);
    }
  });
  return { count, each: { aPlace: { array: place, width: 4 }, aLife: { array: life, width: 2 } } };
}

/** A robed figure 1.7 m tall, standing at the origin. */
export function figure(): THREE.BufferGeometry {
  const part = (g: THREE.BufferGeometry, skin: number) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute("uv");
    return flat.setAttribute("skin", new THREE.Float32BufferAttribute(new Float32Array(flat.getAttribute("position").count).fill(skin), 1));
  };
  return mergeGeometries([part(new THREE.CylinderGeometry(0.17, 0.25, 1.36, 7).translate(0, 0.68, 0), 0), part(new THREE.IcosahedronGeometry(0.15, 1).translate(0, 1.52, 0), 1)]);
}

export const folkMaterial = (uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: FOLK_VERT, fragmentShader: FOLK_FRAG });
export const smokeMaterial = (uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG, transparent: true, depthWrite: false });
