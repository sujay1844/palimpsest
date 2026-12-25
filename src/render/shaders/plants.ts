import { AIR, LIGHT } from "./atmosphere";
import { CLOUDS } from "./clouds";
import { SHADOW } from "./shadow";

/** Maps the ground around the camera, in metres relative to it, onto the little map of cloud shadows. */
export const OVERCAST = /* glsl */ `
const float SPAN = 16000.0;
void level(vec3 up, out vec3 east, out vec3 north) { east = normalize(vec3(up.z, 0.0, -up.x)); north = cross(up, east); }
vec2 overcastAt(vec3 rel, vec3 up) { vec3 e, n; level(up, e, n); return vec2(dot(rel, e), dot(rel, n)) / SPAN + 0.5; }
`;

export const OVERCAST_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec2 vUv; out vec4 color;
${CLOUDS}
${OVERCAST}
uniform vec3 uCamera, uUp, uSun;
void main() {
  vec3 e, n; level(uUp, e, n);
  vec3 at = uCamera + (e * (vUv.x - 0.5) + n * (vUv.y - 0.5)) * SPAN; float rise = CLOUD_KM / max(0.12, dot(uUp, uSun));
  color = vec4(1.0 - 0.72 * cloudCover(normalize(at * 1e-3 + uSun * min(rise, 40.0)), 3.0));
}`;

export const PLANT_VERT = /* glsl */ `
precision highp float; precision highp sampler3D;
${AIR}
${LIGHT}
${OVERCAST}
uniform sampler2D uOvercast; uniform samplerCube uClimateMap;
uniform vec3 uCamera, uUp, uSun, uMoon; uniform float uSeconds, uSunPower, uMoonlight, uSeason, uReach, uDense, uSway, uCloseUp; uniform bool uCasting;
in vec3 tint, card;
in vec4 iPlace, iLook;
out vec3 vColor, vLight, vShade, vNormal, vLocal, vCard, vRel;
out float vNear, vSwap, vClear;
void main() {
  vec3 root = (modelMatrix * vec4(iPlace.xyz, 1.0)).xyz, up = normalize(uCamera + root);
  float dist = length(root), keep = min(1.0, pow(uDense / max(dist, 1.0), 2.0));
  // Plants shrink into the ground one by one with distance, and those that stay spread to fill the gaps.
  float grown = smoothstep(iLook.z, iLook.z + 0.12, keep * 1.12) * (1.0 - smoothstep(uReach * 0.78, uReach, dist * (0.92 + 0.16 * iLook.x)));
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (grown < 0.01) return;
  float tall = iPlace.w * grown, wide = tall * mix(1.0, 2.1, 1.0 - keep) * (0.85 + 0.3 * iLook.x);
  // Detailed trees take over from simple ones close by; both are drawn, dithered, while they change places.
  vSwap = uCloseUp == 0.0 ? 2.0 : uCloseUp > 0.0 ? 1.0 - smoothstep(uCloseUp * 0.82, uCloseUp, dist) : -smoothstep(-uCloseUp * 0.82, -uCloseUp, dist);
  if (uCasting) vSwap = 2.0;
  if (vSwap == 0.0 || (uCloseUp != 0.0 && dist < 2.2)) return;
  vec3 east = normalize(vec3(up.z, 0.0, -up.x)), north = cross(up, east); float s = sin(iLook.y), c = cos(iLook.y);
  vec3 a = east * c + north * s, b = north * c - east * s;
  float gust = sin(uSeconds * 1.3 + dot(root + uCamera * 0.001, vec3(0.05, 0.07, 0.04)) + iLook.y) * 0.6 + sin(uSeconds * 2.9 + iLook.y * 3.0) * 0.4;
  vec3 p = position + vec3(gust, 0.0, gust * 0.6) * uSway * position.y * position.y;
  vec3 world = root + (a * p.x + b * p.z) * wide + up * p.y * tall;
  vNormal = normalize(a * normal.x + b * normal.z + up * normal.y);
  vLocal = p * iPlace.w + iLook.xyz * 40.0;
  // A crown the camera is inside turns see-through, leaving the trunk.
  vClear = card.z > 0.5 ? smoothstep(0.19, 0.30, dist / max(1.0, iPlace.w)) : 1.0;
  vCard = card; vRel = world;
  vNear = 1.0 - smoothstep(60.0, 320.0, dist);
  float mu = dot(up, uSun), h = max(0.0, (length(uCamera) - 1e6 + dot(root, up)) * 1e-3);
  vec3 sun = sunThrough(h, mu) * uSunPower; 
  vec2 tip = (vec2(floor(iLook.w / 256.0), mod(iLook.w, 256.0)) / 255.0 - 0.5) * 3.0;
  // Trees on a slope turned from the sun stand in the hill's own shade.
  sun *= smoothstep(-0.05, 0.12, dot(normalize(up + east * tip.x + north * tip.y), uSun));
  sun *= texture(uOvercast, overcastAt(root, uUp)).r;
  vLight = sun; vShade = shadeLight(h, mu) * uSunPower + vec3(0.35, 0.5, 1.0) * 0.002 * uSunPower * 0.3 + vec3(0.55, 0.7, 1.0) * uMoonlight * max(0.0, dot(up, uMoon)) * 0.6;
  vec4 climate = textureLod(uClimateMap, up, 0.0);
  float now = climate.r * 120.0 - 60.0 - 6.0 * h + climate.g * 40.0 * uSeason * sign(up.y);
  float snow = smoothstep(-5.0, -10.0, now + iLook.x * 4.0) * smoothstep(0.1, 0.7, normal.y);
  vec3 leaf = tint * (0.72 + 0.56 * iLook.x) * mix(vec3(1.0), vec3(1.35, 1.1, 0.6), smoothstep(0.75, 1.0, fract(iLook.y * 7.7)) * 0.6);
  vColor = mix(leaf, vec3(0.75, 0.8, 0.86), snow) * (0.45 + 0.55 * smoothstep(0.0, 0.9, position.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const PLANT_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D; precision highp sampler2DShadow;
${SHADOW}
uniform vec3 uSun; uniform highp sampler3D uNoise; uniform float uLeafy;
/** One layer of small leaves: how far inside a leaf, and how bright that leaf is. */
vec2 leaf(vec2 p, float seed) {
  vec2 cell = floor(p), f = p - cell - 0.5; float h = fract(sin(dot(cell, vec2(12.99, 78.23)) + seed) * 43758.5), a = h * 6.2832, s = sin(a), c = cos(a);
  f += vec2(c, s) * 0.12;
  f = vec2(f.x * c + f.y * s, f.y * c - f.x * s);
  float r = length(f * vec2(1.75, 3.4));
  return vec2((1.0 - r) * step(length((cell + 0.5) * 0.31), 0.8 + 0.35 * h) * (0.6 + 0.4 * h), (0.35 + 0.95 * fract(h * 7.13)) * (1.15 - 0.4 * r));
}
in vec3 vColor, vLight, vShade, vNormal, vLocal, vCard, vRel; in float vNear, vSwap, vClear;
out vec4 color;
void main() {
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (vSwap < 1.0 && (vSwap >= 0.0 ? dither > vSwap : dither < 1.0 + vSwap)) discard;
  if (uLeafy > 0.0 && dither >= min(vClear, length(vRel) * 0.5 - 0.4)) discard;
  vec3 n = normalize(vNormal); float clump = 1.0, leafy = uLeafy;
  if (vCard.z > 0.5) {
    vec4 spray = texture(uNoise, vec3(vCard.xy * 0.34, vLocal.x * 0.02 + vCard.z * 0.37));
    // Needles fan out from a twig; leaves crowd into ragged sprays.
    float seed = floor(vCard.z * 64.0 + 0.5); vec2 a = leaf(vCard.xy * 3.2, seed), b = leaf(vCard.yx * 3.2 + 0.5, seed + 3.0), top = a.x > 0.02 ? a : b;
    float tip = vCard.x * 0.5 + 0.5, spread = abs(vCard.y) / (1.0 - 0.9 * tip * tip), shape = vCard.z > 1.5 ? 1.18 - spread - spread * (0.75 * abs(fract(vCard.x * 5.0 - spread * 1.6) * 2.0 - 1.0) + 0.3 * abs(fract(spread * 13.0 + vCard.x * 9.0) * 2.0 - 1.0))
      : top.x + 0.16;
    if (shape < 0.18) discard;
    clump = vCard.z > 1.5 ? 0.72 + 0.55 * spray.g + 0.12 * shape : top.y;
  } else if (uLeafy > 0.0) {
    vec4 leaf = texture(uNoise, vLocal * 0.09);
    clump = mix(1.0, 0.45 + leaf.a * 0.5 + leaf.r * 0.65, 0.35 + 0.65 * vNear);
    n = normalize(n + (leaf.rgb - 0.5) * 1.4 * uLeafy);
  }
  float facing = max(0.0, dot(n, uSun)), through = 0.3 * max(0.0, 0.55 - 0.45 * dot(n, uSun)) * leafy;
  vec3 sun = vLight * sunlit(vRel, uSun * 2.0);
  color = vec4(vColor * clump * (sun * (facing * 0.8 + through) + vShade * (0.68 + 0.24 * n.y)) / 3.14159, 1.0);
}`;
