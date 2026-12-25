import { MASK, TEXELS_PER_VERTEX, VERTS } from "../patch";
import { AIR, LIGHT } from "./atmosphere";
import { CLOUDS } from "./clouds";
import { OVERLAY } from "./overlay";
import { SHADOW } from "./shadow";
import { WORKS } from "./works";

export const TERRAIN_VERT = /* glsl */ `
uniform highp usampler2DArray uVertices;
uniform vec3 uCamera;
in vec3 iOrigin;
/** Layer, distance where melting into the parent starts and ends, and least melt while fading in. */
in vec4 iInfo;
in float iSkirt;
out vec3 vRel, vNormal;
out vec4 vGround;
out vec2 vMask;
flat out float vLayer;

vec3 unpackNormal(uint bits) {
  vec2 f = unpackSnorm2x16(bits); vec3 n = vec3(f, 1.0 - abs(f.x) - abs(f.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
void main() {
  ivec3 at = ivec3(position.xy, iInfo.x);
  uvec4 a = texelFetch(uVertices, at, 0), b = texelFetch(uVertices, at + ivec3(${VERTS}, 0, 0), 0), c = texelFetch(uVertices, at + ivec3(${VERTS * (TEXELS_PER_VERTEX - 1)}, 0, 0), 0);
  vec3 pos = iOrigin + uintBitsToFloat(a.xyz);
  float melt = max(clamp((length(pos) - iInfo.y) / (iInfo.z - iInfo.y), 0.0, 1.0), iInfo.w);
  pos += uintBitsToFloat(b.xyz) * melt;
  vNormal = mix(unpackNormal(a.w), unpackNormal(b.w), melt);
  vec4 depths = uintBitsToFloat(c);
  vGround = vec4(mix(depths.x, depths.y, melt), depths.z, depths.w, 0.0);
  vRel = pos;
  pos -= normalize(pos + uCamera) * position.z * iSkirt;
  vMask = (0.5 + position.xy / ${VERTS - 1}.0 * ${MASK - 1}.0) / ${MASK}.0;
  vLayer = iInfo.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}`;

/** Sea, lakes and rivers: what is seen in them and through them. */
const WATER = /* glsl */ `
vec3 ripple(vec3 p, vec3 up, float dist, float strength) {
  float t = uSeconds;
  vec3 g = vec3(0.0);
  g += (texture(uNoise, p / 512.0 + vec3(t * 0.006, 0.0, t * 0.004)).rgb - 0.5) * 0.35 * (1.0 - smoothstep(6e3, 5e4, dist));
  g += (texture(uNoise, p / 64.0 + vec3(0.0, t * 0.03, -t * 0.02)).gbr - 0.5) * 0.45 * (1.0 - smoothstep(1e3, 9e3, dist));
  g += (texture(uNoise, p / 16.0 + vec3(-t * 0.05, t * 0.04, 0.0)).brg - 0.5) * 0.4 * (1.0 - smoothstep(150.0, 1.5e3, dist));
  g += (texture(uNoise, p / 4.0 + vec3(t * 0.11, 0.0, t * 0.09)).rbg - 0.5) * 0.3 * (1.0 - smoothstep(20.0, 260.0, dist));
  g -= up * dot(g, up);
  return normalize(up + g * strength);
}
vec3 skySeen(vec3 dir, vec3 up, float h) {
  float mu = dot(up, uSun), z = max(0.02, dot(dir, up)), c = dot(dir, uSun);
  vec3 dome = skyLight(h, mu) / PI, glow = sunThrough(h, mu);
  float haze = exp(-z * 5.0);
  return dome * (0.75 + 1.1 * haze) + glow * miePhase(c, 0.72) * (0.05 + 0.25 * haze) * smoothstep(-0.05, 0.1, mu);
}
vec3 water(vec3 bed, float depth, vec3 view, vec3 up, vec3 p, float dist, float h, vec3 sun, vec3 sky, float choppy, vec3 tint) {
  vec3 n = ripple(p, up, dist, choppy), toEye = -view;
  float seen = max(0.02, dot(n, toEye)), fresnel = 0.02 + 0.98 * pow(1.0 - seen, 5.0);
  float far = smoothstep(2e3, 1.5e5, dist);
  fresnel = mix(fresnel, 0.02 + 0.98 * pow(1.0 - max(0.02, dot(up, toEye)), 5.0) * 0.55, far);
  vec3 light = sun * max(0.0, dot(up, uSun)) + sky;
  vec3 absorb = exp(-vec3(0.36, 0.085, 0.055) * tint * depth * (1.0 + 1.0 / max(0.25, dot(up, toEye))));
  vec3 deep = mix(vec3(0.003, 0.014, 0.034), vec3(0.007, 0.038, 0.046), exp(-depth / 60.0));
  deep *= 1.0 + 0.5 * exp(-depth / 900.0);
  vec3 body = (deep * (1.0 - absorb.b) + bed * absorb) * light / PI;
  vec3 mirror = reflect(view, n); mirror += up * max(0.0, 0.02 - dot(mirror, up));
  vec3 halfway = normalize(uSun + toEye);
  float rough = mix(0.0025 + 0.03 * choppy * choppy * smoothstep(20.0, 4e3, dist), 0.035, far), nh = max(0.0, dot(n, halfway));
  float k = nh * nh * (rough - 1.0) + 1.0, glint = min(rough / (PI * k * k), 60.0) * 0.25;
  return body * (1.0 - fresnel) + skySeen(normalize(mirror), up, h) * fresnel + sun * glint * (0.02 + 0.98 * pow(1.0 - max(0.0, dot(halfway, toEye)), 5.0)) * smoothstep(-0.02, 0.06, dot(up, uSun));
}
`;

/** Written for the finest grid; its cells are this many radians apart. */
const CELL = "0.00875";

export const TERRAIN_FRAG = /* glsl */ `
precision highp float; precision highp sampler2DArray; precision highp sampler3D; precision highp sampler2DShadow;
${AIR}
${LIGHT}
${CLOUDS}
${SHADOW}
const float CELL = ${CELL};
${OVERLAY}
${WORKS}
uniform samplerCube uGroundMap;
uniform sampler2DArray uMasks;
uniform vec3 uCamera, uCameraWrap, uSun, uMoon;
uniform float uSeconds, uSunPower, uSeason, uMoonlight;
in vec3 vRel, vNormal;
in vec4 vGround;
in vec2 vMask;
flat in float vLayer;
out vec4 color;
${WATER}
/** Noise in metres of world space that stays exact close to the eye; the wrap length is a multiple of every size used. */
vec4 grain(vec3 p, float size) { return texture(uNoise, p / size); }

void main() {
  vec3 world = uCamera + vRel, up = normalize(world), n = normalize(vNormal), p = uCameraWrap + vRel;
  float dist = length(vRel); vec3 view = vRel / dist;
  float brim = vGround.x, height = vGround.y, wet = brim > 0.0 ? max(0.02, height < 0.0 ? -height : 2.0 + brim * (30.0 + 60.0 * brim)) + min(dist * 6e-5, 40.0) : 0.0, slope = 1.0 - max(0.0, dot(n, up));
  vec4 broad = grain(up, 0.055), wide = grain(up, 0.0093), mid = grain(up, 0.0021);
  vec4 near = grain(p, 256.0), fine = grain(p, 32.0), tiny = grain(p, 4.0), dust = grain(p, 0.5);
  float close = 1.0 - smoothstep(300.0, 6000.0, dist), closer = 1.0 - smoothstep(30.0, 700.0, dist), closest = 1.0 - smoothstep(5.0, 90.0, dist);
  vec3 ragged = (wide.rgb - 0.5) * 0.016 + (mid.rgb - 0.5) * 0.007 + (near.rgb - 0.5) * 0.0015 * close;
  vec4 ground = texture(uGroundMap, up + ragged), climate = texture(uClimateMap, up + ragged * 0.6);
  vec3 albedo = ground.rgb * ground.rgb; float cover = ground.a;

  float patchy = (wide.r - 0.5) * 0.5 + (mid.g - 0.5) * 0.7 + (near.b - 0.5) * 0.6 * close;
  float seaWarmth = climate.r * 120.0 - 60.0 + (wide.g - 0.5) * 5.0, swing = climate.g * 40.0;
  float mean = seaWarmth - 0.006 * max(0.0, height), now = mean + swing * uSeason * (up.y > 0.0 ? 1.0 : -1.0) * smoothstep(0.0, 0.15, abs(up.y));
  float trees = cover * smoothstep(-1.0, 4.0, mean + swing - 6.0) * (1.0 - smoothstep(0.22, 0.42, slope));

  // Broad variation, then the forest floor, dry grass and bare soil that show between the trees.
  albedo *= 1.0 + 0.7 * patchy + (broad.b - 0.5) * 0.35;
  albedo = mix(albedo, albedo * vec3(1.25, 1.12, 0.8), smoothstep(0.45, 0.7, mid.a) * 0.4);
  float canopy = smoothstep(0.08, 0.5, trees);
  vec3 crowns = mix(vec3(0.046, 0.080, 0.026), vec3(0.033, 0.058, 0.028), smoothstep(9.0, 3.0, mean)) * (1.0 + 0.5 * patchy);
  float tufted = mix(0.5, smoothstep(0.36, 0.6, fine.a * 0.7 + near.a * 0.3), 1.0 - smoothstep(6e3, 2e4, dist));
  albedo = mix(albedo, crowns * (0.4 + 0.7 * tufted), canopy * mix(0.5, 0.94, smoothstep(200.0, 2000.0, dist)));
  albedo *= 1.0 + closer * (fine.r - 0.5) * 0.9 + closest * ((tiny.g - 0.5) * 1.1 + (dust.r - 0.5) * 1.1);
  vec3 litter = vec3(0.085, 0.062, 0.036) * (0.7 + 0.6 * tiny.a);
  albedo = mix(albedo, litter, closer * trees * smoothstep(0.42, 0.6, fine.g * 0.6 + tiny.r * 0.4) * 0.75);
  albedo *= 1.0 - 0.16 * clamp(vGround.z, -1.0, 1.0);

  vec3 stone = mix(vec3(0.19, 0.17, 0.15), vec3(0.33, 0.27, 0.215), smoothstep(0.35, 0.65, broad.r));
  float beds = grain(vec3(height * 0.004 + (near.r - 0.5) * 0.5, broad.g * 2.0, 0.3), 1.0).r;
  stone *= 0.72 + 0.55 * beds + (near.a - 0.5) * 0.5 * close + (fine.a - 0.5) * 0.7 * closer + (tiny.r - 0.5) * 0.5 * closest;
  float bare = smoothstep(0.13, 0.3, slope + patchy * 0.13 + (fine.g - 0.5) * 0.1 * closer);
  bare = max(bare, smoothstep(2.0, -6.0, mean + swing - 8.0 + patchy * 6.0) * 0.6);
  albedo = mix(albedo, stone, bare);

  float shore = smoothstep(-0.009, -0.004, brim + (near.g - 0.5) * 0.005 + (wide.r - 0.5) * 0.008) * (1.0 - smoothstep(0.03, 0.12, slope)) * smoothstep(-2.0, 6.0, mean) * smoothstep(30.0, 12.0, height) * (1.0 - 0.85 * smoothstep(3e4, 1.5e5, dist));
  vec3 sand = vec3(0.50, 0.41, 0.28) * (0.85 + 0.3 * fine.b);
  albedo = mix(albedo, sand, shore);

  float lie = 1.0 - smoothstep(0.2, 0.5, slope + (near.g - 0.5) * 0.12 * close);
  float lasting = smoothstep(5.5, 2.5, mean + swing + patchy * 5.0), passing = smoothstep(-5.0, -9.0, now + patchy * 6.0) * (1.0 - 0.55 * trees);
  float snow = max(lasting, passing) * mix(1.0, lie, 0.92);
  albedo = mix(albedo, vec3(0.60, 0.645, 0.70) * (0.72 + 0.26 * wide.r + 0.2 * mid.g + 0.12 * near.r), snow);

  vec4 lines = texture(uMasks, vec3(vMask, vLayer));
  float pixel = dist * uPixel / max(0.25, abs(dot(view, up))), glow = 0.0;
  Town town;
  if (brim < -0.004 && townNear((vMask - 0.5 / ${MASK}.0) * ${MASK}.0 / ${MASK - 1}.0, vLayer, up, town)) {
    vec3 away = up - town.site, east = normalize(vec3(town.site.z, 0.0, -town.site.x));
    vec2 q = vec2(dot(away, east), dot(away, cross(town.site, east))) * 1e6;
    float r = length(q), ragged = (near.g - 0.5) * 0.25 + (mid.b - 0.5) * 0.9 + (wide.g - 0.5) * 1.1;
    float ploughed = (1.0 - smoothstep(0.86, 0.94, r / max(1.0, town.fields) + ragged)) * (1.0 - smoothstep(0.1, 0.16, slope + (near.r - 0.5) * 0.05)) * smoothstep(4.0, 8.0, mean + swing) * (1.0 - snow);
    float ripe = clamp(0.62 + 0.5 * uSeason * (up.y > 0.0 ? 1.0 : -1.0), 0.0, 1.0);
    if (ploughed > 0.0 && town.fields > 0.0) albedo = mix(albedo, ploughland(q, pixel, ripe) * (0.8 + 0.4 * near.b) * (1.0 + closer * (fine.r - 0.5) * 0.6 + closest * (tiny.g - 0.5) * 0.8), ploughed);
    float paved = (1.0 - smoothstep(0.9, 1.06, r / town.streets + ragged * 0.12)) * (1.0 - 0.8 * snow);
    vec3 roofs = mix(vec3(0.30, 0.17, 0.115), vec3(0.34, 0.29, 0.22), smoothstep(0.35, 0.65, fine.b * 0.5 + near.a * 0.5));
    vec3 trampled = vec3(0.215, 0.175, 0.125) * (0.85 + 0.3 * fine.b) * (1.0 + closest * (tiny.g - 0.5) * 0.7);
    trampled = mix(trampled, crop(0.5, 0.0) * (0.7 + 0.6 * fine.g), smoothstep(0.47, 0.56, near.a * 0.6 + fine.a * 0.4) * 0.8 * smoothstep(4.0, 9.0, mean + swing) * smoothstep(0.15, 0.4, cover + 0.2));
    albedo = mix(albedo, mix(trampled, roofs, smoothstep(6e3, 1.4e4, dist)), paved * 0.92);
    glow = town.fields > 0.0 ? paved * smoothstep(0.03, -0.09, dot(up, uSun)) * (0.25 + 1.5 * smoothstep(0.5, 0.62, fine.r * 0.5 + near.g * 0.5)) : 0.0;
  }
  float trodden = lines.g * step(lines.b * 255.0, uYearCode + 0.5) * (uYearCode < lines.a * 255.0 ? 1.0 : 0.3) * step(brim, 0.0);
  albedo = mix(albedo, vec3(0.27, 0.215, 0.145) * (0.8 + 0.4 * fine.a) * (1.0 + closest * (tiny.r - 0.5) * 0.5), trodden * (1.0 - 0.6 * snow) * 0.9);

  if (uOverlay > 0.0 && brim <= 0.0) albedo = overlaid(albedo, normalize(up + (broad.gbr - 0.5) * 0.014 + (wide.gbr - 0.5) * 0.0016 + (mid.gbr - 0.5) * 0.0004), dist);

  float mu = dot(up, uSun), h = max(0.0, height) * 1e-3;
  vec3 sun = sunThrough(h, mu) * uSunPower, sky = shadeLight(h, mu) * uSunPower;
  float rise = (CLOUD_KM - h) / max(0.12, mu);
  if (rise > 0.0) sun *= 1.0 - 0.72 * cloudCover(normalize(up * 1000.0 + uSun * min(rise, 40.0)), max(3.0, dist * 1e-6));
  sun *= sunlit(vRel, n);
  vec3 bump = (near.rgb - 0.5) * 0.35 * close * (0.3 + bare) + (fine.rgb - 0.5) * 0.55 * closer * (0.35 + bare) + ((tiny.gbr - 0.5) * 0.7 + (dust.gbr - 0.5) * 0.6) * closest;
  vec3 nb = normalize(n + (bump - up * dot(bump, up) * 0.5) * (1.0 - 0.75 * snow));
  float facing = max(0.0, dot(nb, uSun)) * smoothstep(-0.06, 0.08, dot(n, uSun)), open = 0.5 + 0.5 * dot(nb, up);
  open *= 1.0 - 0.28 * clamp(vGround.z * 0.8, 0.0, 1.0);
  vec3 moon = vec3(0.55, 0.7, 1.0) * uMoonlight * max(0.0, dot(nb, uMoon)) * smoothstep(-0.05, 0.1, dot(up, uMoon));
  vec3 night = vec3(0.35, 0.5, 1.0) * 0.0006 * uSunPower + moon;
  vec3 lit = albedo / PI * (sun * facing + sky * open + (sun * max(0.0, mu) + sky) * albedo * (1.0 - open) * 0.6 + night);

  lit += vec3(1.0, 0.5, 0.17) * glow * 0.32 * smoothstep(4e3, 1.6e4, dist);

  // Where a road meets a river, a plank bridge carries it over.
  float river = lines.r * (1.0 - smoothstep(0.35, 0.75, trodden) * step(pixel, 60.0));
  float seaIce = smoothstep(-2.6, -4.4, seaWarmth + swing + patchy * 5.0), pack = smoothstep(-7.0, -11.0, seaWarmth + (now - mean) + patchy * 7.0);
  vec3 flood = sun * 1.0;
  vec3 stream = vec3(0.0);
  if (river > 0.003) {
    vec3 mud = mix(albedo * 0.5, vec3(0.05, 0.045, 0.03), 0.6);
    stream = water(mud, 5.0, view, up, p, dist, h, flood, sky + night, 0.35, vec3(1.0, 2.0, 3.6));
    stream = mix(stream, vec3(0.6, 0.68, 0.74) / PI * (sun * max(0.0, mu) + sky + night), smoothstep(-4.0, -9.0, now) * 0.85);
  }
  if (wet > 0.0) {
    float blow = 0.55 + 0.6 * broad.g;
    vec3 bed = mix(sand * 0.9, vec3(0.05, 0.07, 0.05), height < 0.0 ? smoothstep(2.0, 40.0, wet) * 0.7 : 0.9);
    lit = water(bed, wet, view, up, p, dist, h, flood, sky + night, blow, vec3(1.0));
    float surf = smoothstep(1.6, 0.0, wet) * (1.0 - smoothstep(1500.0, 9000.0, dist));
    float wash = smoothstep(0.45, 0.62, fine.a * 0.6 + near.g * 0.4 + 0.12 * sin(wet * 5.0 + uSeconds * 0.8 + near.r * 12.0));
    lit = mix(lit, vec3(0.8) / PI * (sun * max(0.0, mu) + sky), surf * wash * 0.75);
    float ice = max(seaIce, pack) * smoothstep(0.0, 0.02, brim);
    float leads = smoothstep(0.40, 0.46, abs(wide.a - 0.5) + abs(mid.a - 0.5) * 0.5 + 0.38 + 0.3 * seaIce * lasting);
    vec3 floe = vec3(0.70, 0.78, 0.85) * (0.86 + 0.2 * mid.r + 0.1 * near.b);
    lit = mix(lit, floe / PI * (sun * max(0.0, mu) + sky + night), ice * leads);
    // A river's silt fans out where it meets still water.
    lit = mix(lit, stream, smoothstep(0.0, 0.75, river) * (1.0 - smoothstep(0.0, 0.12, brim)));
  } else lit = mix(lit, stream, smoothstep(0.0, 0.75, river));
  color = vec4(lit, 1.0);
}`;
