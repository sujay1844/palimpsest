import { AIR, LIGHT } from "../../render/shaders/atmosphere";
import { OVERCAST } from "../../render/shaders/plants";
import { SHADOW } from "../../render/shaders/shadow";

/** Sun and sky as they reach a point near the camera, for things too small to need more. */
export const LIT = /* glsl */ `
precision highp float; precision highp sampler3D;
${AIR}
${LIGHT}
${OVERCAST}
uniform sampler2D uOvercast;
uniform vec3 uCamera, uUp, uSun, uMoon; uniform float uSunPower, uMoonlight, uSeconds, uYear; uniform bool uCasting;
float reach(vec3 world, out vec3 light, out vec3 shade) {
  vec3 up = normalize(uCamera + world); float mu = dot(up, uSun), h = max(0.0, (length(uCamera) - 1e6 + dot(world, up)) * 1e-3);
  light = sunThrough(h, mu) * uSunPower * texture(uOvercast, overcastAt(world, uUp)).r;
  shade = shadeLight(h, mu) * uSunPower + vec3(0.35, 0.5, 1.0) * 0.0006 * uSunPower + vec3(0.55, 0.7, 1.0) * uMoonlight * max(0.0, dot(up, uMoon)) * 0.6;
  return mu;
}`;

export const FOLK_VERT = /* glsl */ `${LIT}
in vec3 aA, aB, aC, aD; in vec4 aGait; in vec2 aLife; in float skin;
out vec3 vColour, vNormal, vRel, vLight, vShade;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (uCasting || uYear < aLife.x || uYear >= aLife.y) return;
  vec3 root = (modelMatrix * vec4(aB, 1.0)).xyz; float far = length(root);
  if (far > 900.0) return;
  float len = distance(aA, aB) + distance(aB, aC) + distance(aC, aD), lap = uSeconds * aGait.y / (2.0 * len) + aGait.x, there = fract(lap) * 2.0, along = 3.0 * (there < 1.0 ? there : 2.0 - there), part = fract(along);
  vec3 a = along < 1.0 ? aA : along < 2.0 ? aB : aC, b = along < 1.0 ? aB : along < 2.0 ? aC : aD, go = normalize(b - a + vec3(1e-4, 0.0, 0.0)) * (there < 1.0 ? 1.0 : -1.0), side = normalize(vec3(go.z, 0.0, -go.x));
  float stride = uSeconds * aGait.y * 4.6 + aGait.x * 60.0;
  vec3 p = position * (0.86 + 0.24 * fract(aGait.z * 17.0));
  p.x *= 1.15;
  p += vec3(0.05 * sin(stride) * p.y, 0.035 * abs(cos(stride)), 0.0);
  vec3 local = mix(a, b, clamp(part, 0.0, 1.0)) + side * aGait.w * (there < 1.0 ? 1.0 : -1.0) + side * p.x + vec3(0.0, p.y, 0.0) + go * p.z;
  vec3 world = (modelMatrix * vec4(local, 1.0)).xyz;
  float mu = reach(world, vLight, vShade);
  // Most people are indoors after dark.
  if (mu < -0.06 && fract(aGait.z * 7.0) > 0.18) return;
  float dye = fract(aGait.z * 5.3);
  vec3 cloth = dye < 0.3 ? vec3(0.36, 0.30, 0.21) : dye < 0.5 ? vec3(0.22, 0.13, 0.07) : dye < 0.64 ? vec3(0.32, 0.07, 0.045) : dye < 0.78 ? vec3(0.06, 0.12, 0.23) : dye < 0.9 ? vec3(0.45, 0.42, 0.35) : vec3(0.36, 0.22, 0.05);
  vColour = mix(cloth, mix(vec3(0.40, 0.25, 0.16), vec3(0.12, 0.065, 0.04), fract(aGait.z * 11.0)), skin);
  vNormal = mat3(modelMatrix) * (side * normal.x + vec3(0.0, normal.y, 0.0) + go * normal.z); vRel = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const FOLK_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D; precision highp sampler2DShadow;
${SHADOW}
uniform vec3 uSun;
in vec3 vColour, vNormal, vRel, vLight, vShade; out vec4 color;
void main() { vec3 n = normalize(vNormal); color = vec4(vColour * (vLight * sunlit(vRel, n) * max(0.0, dot(n, uSun)) + vShade * 0.75) / 3.14159, 1.0); }`;

export const SMOKE_VERT = /* glsl */ `${LIT}
in vec4 aPlace; in vec2 aLife;
out vec2 vAt; out vec3 vColour; out float vThick, vSeed;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (uCasting || uYear < aLife.x || uYear >= aLife.y) return;
  float age = fract(uSeconds / 11.0 + aPlace.w), puff = floor(uSeconds / 11.0 + aPlace.w);
  vec3 root = (modelMatrix * vec4(aPlace.xyz, 1.0)).xyz; float far = length(root);
  if (far > 3500.0) return;
  vec2 stir = vec2(sin(puff * 12.9 + aPlace.w * 71.0), cos(puff * 7.3 + aPlace.w * 47.0));
  vec3 drift = vec3(age * age * 11.0 + stir.x * age * 1.6, age * 12.0 - age * age * 3.0, age * age * 4.0 + stir.y * age * 1.6);
  vec3 world = (modelMatrix * vec4(aPlace.xyz + drift, 1.0)).xyz, light, shade;
  reach(world, light, shade);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), top = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  world += (right * position.x + top * position.y) * (0.45 + age * 3.4);
  vAt = position.xy; vSeed = aPlace.w * 9.0 + puff;
  vThick = 0.5 * smoothstep(0.0, 0.08, age) * pow(1.0 - age, 1.6) * smoothstep(3500.0, 2200.0, far);
  vColour = vec3(0.62, 0.64, 0.68) * (light * 0.45 + shade) / 3.14159;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const SMOKE_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform sampler3D uNoise;
in vec2 vAt; in vec3 vColour; in float vThick, vSeed; out vec4 color;
void main() {
  float edge = length(vAt) + (texture(uNoise, vec3(vAt * 0.09, vSeed * 0.13)).r - 0.5) * 0.9;
  color = vec4(vColour, vThick * smoothstep(1.0, 0.1, edge));
}`;
