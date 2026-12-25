import { LIT } from "./life";

export const SHIP_VERT = /* glsl */ `${LIT}
in vec3 aSpot, aAhead; in vec2 aKind; in float part;
out vec3 vNormal, vLight, vShade, vLocal, vUp; out float vPart, vSeed;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (uCasting) return;
  // Seen from high up, ships are drawn larger than life so that they can be seen at all.
  float dist = length(aSpot), grown = aKind.x * clamp(dist / 1400.0, 1.0, 7.0);
  vec3 up = normalize(uCamera + aSpot), right = cross(up, aAhead), p = position;
  float roll = 0.05 * sin(uSeconds * 1.1 + aKind.y * 40.0) * step(part, 2.5), heave = 0.22 * sin(uSeconds * 0.8 + aKind.y * 90.0) * step(part, 2.5);
  p = vec3(p.x + p.y * roll, p.y + heave - p.x * roll, p.z);
  vec3 world = aSpot + (right * p.x + up * p.y + aAhead * p.z) * grown;
  reach(world, vLight, vShade);
  vNormal = right * normal.x + up * normal.y + aAhead * normal.z; vLocal = position; vPart = part; vSeed = aKind.y; vUp = up;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const SHIP_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform vec3 uSun; uniform sampler3D uNoise; uniform float uSeconds;
in vec3 vNormal, vLight, vShade, vLocal, vUp; in float vPart, vSeed; out vec4 color;
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal), colour;
  float through = 0.0;
  if (vPart < 0.5) colour = vec3(0.13, 0.075, 0.04) * (0.75 + 0.35 * step(0.3, fract(vLocal.y * 2.2)));
  else if (vPart < 1.5) {
    vec3 dye = vSeed < 0.5 ? vec3(0.66, 0.58, 0.44) : vSeed < 0.75 ? vec3(0.42, 0.10, 0.06) : vec3(0.60, 0.42, 0.16);
    colour = mix(dye, vec3(0.70, 0.64, 0.52), step(0.5, fract(vLocal.x * 0.42 + 0.25)) * step(0.35, vSeed)); through = 0.5;
  } else if (vPart < 2.5) colour = vec3(0.20, 0.125, 0.07);
  else {
    float foam = texture(uNoise, vec3(vLocal.xz * 0.09 + vec2(0.0, uSeconds * 0.05), vSeed)).r;
    if (foam < 0.42 + 0.3 * smoothstep(0.0, -22.0, vLocal.z)) discard;
    colour = vec3(0.6); n = vUp;
  }
  float mu = dot(n, uSun);
  color = vec4(colour * (vLight * (max(0.0, mu) + through * max(0.0, -mu)) + vShade * 0.8) / 3.14159, 1.0);
}`;
