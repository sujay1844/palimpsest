import { AIR, LIGHT } from "../../render/shaders/atmosphere";
import { OVERCAST } from "../../render/shaders/plants";
import { SHADOW } from "../../render/shaders/shadow";

export const TOWN_VERT = /* glsl */ `
precision highp float; precision highp sampler3D;
${AIR}
${LIGHT}
${OVERCAST}
uniform sampler2D uOvercast;
uniform vec3 uCamera, uUp, uSun, uMoon; uniform float uYear, uSunPower, uMoonlight;
in vec2 aLife; in vec3 aWall;
#ifdef INSTANCED
in vec4 aPlace, aSize; in vec3 aRoof; in float roof; in vec2 aFate;
#endif
out vec3 vColour, vNormal, vLocal, vRel, vLight, vShade, vFace, vUp; out float vRoof, vSeed, vNight, vRuin;
flat out vec3 vSize;
const float CHIMNEY = 0.9;
void main() {
  float built = clamp((uYear - aLife.x) / 12.0 + 0.001, 0.0, 1.0), decay = clamp((uYear - aLife.y) / 250.0, 0.0, 1.0);
  vec3 p = position, n = normal;
  vRoof = 0.0; vSeed = 0.0; vSize = vec3(1.0); vColour = aWall; vLocal = position; vFace = normal; vRuin = decay;
  #ifdef INSTANCED
    float standing = built * mix(1.0, 0.16 + 0.3 * fract(aSize.w * 37.0), decay);
    vRoof = roof; vSeed = aSize.w; vSize = aSize.xyz;
    vColour = mix(aWall, mix(aRoof, aWall, step(0.05, decay)), roof);
    if (roof > 0.5) p.y = min(p.y, 1.0) + max(0.0, p.y - 1.0) * aFate.y;
    else if (p.y > 1.5) p.y = fract(aSize.w * 23.0) < 0.3 ? 1.0 : 1.0 + (p.y - 2.0) * aFate.y + CHIMNEY / aSize.y;
    float flatRoof = mix(p.y, min(p.y, 1.0), smoothstep(0.0, 0.3, decay));
    p = vec3(p.x * aSize.x, (flatRoof < 0.0 ? flatRoof * 3.0 : flatRoof * aSize.y * standing), p.z * aSize.z);
    vLocal = p;
    n = normalize(n / vec3(aSize.x, aSize.y * (roof > 0.5 ? max(aFate.y, 0.02) : 1.0), aSize.z));
    float c = cos(aPlace.w), s = sin(aPlace.w);
    p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z) + aPlace.xyz;
    n = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
  #endif
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (built <= 0.0015) return;
  #ifdef INSTANCED
    if (uYear >= aFate.x) return;
  #else
    if (decay >= 1.0) return;
  #endif
  vec3 world = (modelMatrix * vec4(p, 1.0)).xyz, up = normalize(uCamera + world);
  vRel = world; vUp = up; vNormal = mat3(modelMatrix) * n;
  float mu = dot(up, uSun), h = max(0.0, (length(uCamera) - 1e6 + dot(world, up)) * 1e-3);
  vLight = sunThrough(h, mu) * uSunPower * texture(uOvercast, overcastAt(world, uUp)).r;
  vShade = shadeLight(h, mu) * uSunPower + vec3(0.35, 0.5, 1.0) * 0.0006 * uSunPower + vec3(0.55, 0.7, 1.0) * uMoonlight * max(0.0, dot(up, uMoon)) * 0.6;
  vNight = smoothstep(0.05, -0.08, mu + 0.05 * fract(vSeed * 91.0)) * step(uYear, aLife.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const TOWN_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D; precision highp sampler2DShadow;
${SHADOW}
uniform vec3 uSun; uniform highp sampler3D uNoise;
in vec3 vColour, vNormal, vLocal, vRel, vLight, vShade, vFace, vUp; in float vRoof, vSeed, vNight, vRuin;
flat in vec3 vSize;
out vec4 color;
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal), colour = vColour, glow = vec3(0.0);
  float dist = length(vRel), near = 1.0 - smoothstep(60.0, 700.0, dist);
  #ifdef INSTANCED
    colour *= 0.86 + 0.28 * texture(uNoise, vLocal * 0.11 + vSeed * 7.0).r;
    if (vRoof < 0.5 && abs(vFace.y) < 0.5) {
      // Doors and windows, laid out from each wall's own middle so that none is cut by a corner.
      bool side = abs(vFace.x) > 0.5; float across = side ? vLocal.z : vLocal.x, wide = side ? vSize.z : vSize.x, bays = max(1.0, floor(wide / 2.9));
      vec2 pane = vec2((across / wide + 0.5) * bays, vLocal.y / 2.9), id = floor(pane), f = fract(pane);
      float fits = step((id.y + 0.86) * 2.9, vSize.y) * step(0.0, vLocal.y) * step(0.0, id.x) * step(id.x, bays - 1.0);
      bool door = id.y < 0.5 && !side && id.x == floor(fract(vSeed * 13.7) * bays);
      vec2 frame = abs(f - (door ? vec2(0.5, 0.36) : vec2(0.5, 0.56))) - (door ? vec2(0.17, 0.37) : vec2(0.13, 0.19)); float hole = max(frame.x, frame.y), aa = max(0.012, fwidth(pane.x) * 0.7);
      float open = (1.0 - smoothstep(-aa, aa, hole)) * fits, trim = (1.0 - smoothstep(0.05 - aa, 0.05 + aa, hole)) * fits;
      float lit = step(0.52, fract(sin(dot(id, vec2(12.9, 78.2)) + vSeed * 431.0 + (side ? 3.0 : 0.0) + sign(vFace.x + vFace.z)) * 43758.5));
      colour *= 0.7 + 0.3 * smoothstep(-0.2, 2.2, vLocal.y);
      colour = mix(colour, colour * 0.55, (trim - open) * near);
      colour = mix(colour, door ? vec3(0.09, 0.045, 0.02) : vec3(0.02, 0.018, 0.016), open * (1.0 - vRuin * 0.5));
      if (!door) glow = vec3(1.0, 0.46, 0.13) * open * lit * vNight * 0.55;
    } else if (vRoof > 0.5) {
      // Courses of tiles, slates or straw, each a slightly different shade.
      float close = 1.0 - smoothstep(20.0, 120.0, dist), course = length(vLocal.yz) / 0.42; vec2 one = vec2(floor(course), floor(vLocal.x / 0.36 + 0.5 * mod(floor(course), 2.0)));
      float shade = fract(sin(dot(one, vec2(41.3, 17.7)) + vSeed * 91.0) * 9137.3);
      colour *= mix(1.0, (0.8 + 0.34 * shade) * (0.7 + 0.42 * smoothstep(0.0, 0.35, fract(course))), close) * (0.8 + 0.4 * texture(uNoise, vLocal * 0.045 + vSeed * 3.0).a);
    }
  #else
    colour *= 0.82 + 0.36 * texture(uNoise, vLocal * 0.07).r;
  #endif
  colour = mix(colour, vec3(0.10, 0.12, 0.05), vRuin * 0.55 * smoothstep(0.42, 0.6, texture(uNoise, vLocal * 0.05 + 0.3).g));
  vec3 sun = vLight * sunlit(vRel, n);
  color = vec4(colour * (sun * max(0.0, dot(n, uSun)) + vShade * (0.62 + 0.3 * dot(n, vUp))) / 3.14159 + glow, 1.0);
}`;
