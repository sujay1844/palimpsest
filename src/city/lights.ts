import { AdditiveBlending, BufferAttribute, BufferGeometry, GLSL3, Points, ShaderMaterial } from "three";
import type { View } from "../render";
import { RADIUS } from "../render/relief";
import { turnOf, type Settlement } from "../sim/people";
import { radiusFor } from "./footprint";

const VERT = /* glsl */ `
uniform vec3 uCamera, uSun; uniform float uPixel, uRatio;
in float glow;
out float vBright;
void main() {
  vec3 rel = position - uCamera, up = normalize(position); float dist = length(rel), wide = glow * 2.6 / (dist * uPixel);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float dark = smoothstep(0.06, -0.1, dot(up, uSun)) * smoothstep(2.0e4, 6.0e4, dist);
  if (glow <= 0.0 || dark <= 0.0 || dot(rel, up) > 0.0) return;
  float shown = clamp(wide, 1.8, 14.0);
  // Smaller than a pixel, a town keeps its light but not its size; the eye is kinder to faint lights than arithmetic is.
  vBright = dark * pow(min(1.0, wide / shown), 0.75);
  gl_PointSize = shown * uRatio;
  gl_Position = projectionMatrix * viewMatrix * vec4(rel * 0.985, 1.0);
}`;
const FRAG = /* glsl */ `
in float vBright; out vec4 color;
void main() { float r = length(gl_PointCoord - 0.5) * 2.0; color = vec4(vec3(1.0, 0.55, 0.2) * exp(-3.2 * r * r) * smoothstep(1.0, 0.7, r) * vBright * 2.4, 0.0); }`;

/** Every town's lamplight, as seen from far above the dark side. */
export function createLights(view: View, towns: readonly Settlement[]) {
  const glow = new Float32Array(towns.length), geometry = new BufferGeometry(), ratio = { value: 1 };
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(towns.flatMap((t) => { const r = RADIUS + Math.max(0, view.heightAt(t.site)); return t.site.map((v) => v * r); })), 3));
  geometry.setAttribute("glow", new BufferAttribute(glow, 1));
  const material = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...view.uniforms, uRatio: ratio }, blending: AdditiveBlending, transparent: true, depthWrite: false });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const remove = view.addLayer({ object: points, update: ({ aboveGround }) => { points.visible = aboveGround > 15_000; ratio.value = view.renderer.getPixelRatio(); }, dispose: () => { geometry.dispose(); material.dispose(); } });
  return {
    setYear(year: number) {
      const turn = turnOf(year);
      towns.forEach((t, i) => { glow[i] = t.population[turn]! > 0 ? radiusFor(t.population[turn]!) : 0; });
      geometry.getAttribute("glow").needsUpdate = true;
    },
    remove,
  };
}
