import { expect, test } from "bun:test";
import * as THREE from "three";
import { planTown, type Site } from "../src/city/plan";
import { buildTown, type TownUniforms } from "../src/city/scene";
import { sampleTown } from "./sample-town";

const river: Site = { wet: (x, y) => Math.abs(y - 140) < 22, slope: () => 0.05 }, town = sampleTown(20_000), plan = planTown(town, [0.3, 2.2, 4.1], river, "s");
const uniforms: TownUniforms = { uYear: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColour: { value: new THREE.Color(1, 1, 1) }, uSkyColour: { value: new THREE.Color(1, 1, 1) }, uNight: { value: 0 } };

test("every building, wall and monument becomes finite geometry sitting on the ground", () => {
  const group = buildTown(town, plan, (x) => 100 + x * 0.01, uniforms), meshes = group.children as THREE.Mesh[];
  const placed = meshes.map((m) => m.geometry).filter((g): g is THREE.InstancedBufferGeometry => g instanceof THREE.InstancedBufferGeometry);
  expect(placed.reduce((s, g) => s + g.instanceCount, 0)).toBe(plan.buildings.length);
  for (const m of meshes) for (const a of Object.values(m.geometry.attributes)) expect((a.array as Float32Array).every(Number.isFinite)).toBe(true);
  for (const g of placed) { const p = g.getAttribute("aPlace"); for (let i = 0; i < p.count; i++) expect(p.getY(i)).toBeCloseTo(100 + p.getX(i) * 0.01, 3); }
});
