import { AIR, LIGHT } from "./atmosphere";
import { CLOUDS } from "./clouds";

export const SKY_VERT = /* glsl */ `
uniform mat4 uUnproject; // camera axes, scaled so a corner of the screen maps onto its ray
out vec2 vUv; out vec3 vRay;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vRay = mat3(uUnproject) * vec3(position.xy, 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Lays air, clouds, sun and moon over the finished scene, using its depth. */
export const SKY_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec2 vUv; in vec3 vRay; out vec4 color;
${AIR}
${LIGHT}
${CLOUDS}
uniform sampler2D uScene, uDepth;
uniform vec3 uUp, uSun, uMoon;
uniform vec2 uDepthMap;
uniform float uHeight, uSunPower, uMoonlight, uClear;

struct Cloud { float at; vec3 light; float cover; };

Cloud cloudAlong(vec3 dir, float mu, float limit) {
  Cloud c = Cloud(1e9, vec3(0.0), 0.0);
  float r = GROUND + uHeight, shell = GROUND + CLOUD_KM, side = uHeight > CLOUD_KM ? -1.0 : 1.0;
  float t = reach(r, mu, shell, side);
  if (t <= 0.0 || t > limit) return c;
  vec3 p = uUp * r + dir * t, n = normalize(p);
  float footprint = t * 0.0012 / max(0.12, abs(dot(n, dir))), sunMu = dot(n, uSun);
  float cover = cloudCover(n, footprint);
  if (cover < 0.004) return c;
  float step1 = clamp(footprint * 2.0, 2.0, 14.0);
  float toward = cloudCover(normalize(p + (uSun - n * sunMu * 0.7) * step1), footprint), further = cloudCover(normalize(p + (uSun - n * sunMu * 0.7) * step1 * 2.8), footprint);
  float shade = exp(-1.1 * max(0.0, toward - cover * 0.55) - 0.9 * max(0.0, further - cover * 0.6));
  vec3 sun = sunThrough(CLOUD_KM + 1.0, sunMu) * uSunPower, sky = skyLight(CLOUD_KM, sunMu) * uSunPower;
  float forward = miePhase(dot(dir, uSun), 0.6) * 1.2;
  if (side < 0.0) c.light = sun * (0.23 * shade * (0.45 + 0.55 * smoothstep(-0.05, 0.4, sunMu)) + forward * 0.06) + sky * 0.24;
  else c.light = sun * (0.14 * exp(-2.2 * cover) * shade + 0.045 * shade + forward * exp(-3.0 * cover) * 0.5) + sky * mix(0.30, 0.17, cover);
  c.light += vec3(0.35, 0.5, 1.0) * uMoonlight * 0.05 * smoothstep(-0.1, 0.2, dot(n, uMoon));
  c.cover = pow(cover, 0.8) * mix(0.94, 1.0, cover) * smoothstep(0.05, 0.9, abs(uHeight - CLOUD_KM)) * smoothstep(420.0, 120.0, side < 0.0 ? 0.0 : t);
  // Mountains rise into the cloud softly.
  if (limit < 1e8) c.cover *= smoothstep(0.0, 1.4, (limit - t) * abs(dot(n, dir)));
  c.at = t;
  return c;
}

vec3 moonSeen(vec3 dir) {
  float size = 0.0085, c = dot(dir, uMoon);
  if (c < cos(size)) return vec3(0.0);
  vec3 side = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), over = cross(side, uMoon);
  vec2 q = vec2(dot(dir, side), dot(dir, over)) / sin(size); float z = sqrt(max(0.0, 1.0 - dot(q, q)));
  vec3 n = side * q.x + over * q.y - uMoon * z;
  float seas = texture(uNoise, n * 0.16 + 0.4).r * 0.7 + texture(uNoise, n * 0.6).g * 0.3;
  return vec3(0.95, 0.93, 0.88) * mix(0.28, 0.75, smoothstep(0.38, 0.58, seas)) * max(0.0, dot(n, uSun)) * smoothstep(0.0, 0.25, z) * 0.09 * uSunPower;
}

void main() {
  vec4 seen = texture(uScene, vUv); vec3 dir = normalize(vRay);
  float depth = texture(uDepth, vUv).r, dist = 1e9;
  bool open = depth == uClear, edge = !open && seen.a < 0.995;
  if (!open) dist = uDepthMap.y / ((uClear > 0.5 ? depth * 2.0 - 1.0 : depth) + uDepthMap.x) * length(vRay) * 1e-3;
  // Half-covered edge pixels take their air from the sky behind them, or skylines would be ringed with dark lines.
  float haze = edge ? 1.0 - exp(-airAt(uHeight).extinction.g * dist) : 0.0;
  if (edge) dist = 1e9;
  float thin = open || edge ? 1.0 : 0.3;
  float r = GROUND + uHeight, mu = dot(dir, uUp), sunCos = dot(dir, uSun);
  float t0 = 0.0, t1 = reach(r, mu, TOP, 1.0);
  if (uHeight > TOP - GROUND) t0 = reach(r, mu, TOP, -1.0);
  bool air = t1 > 0.0;
  vec3 behind = seen.rgb;
  if (open) {
    float disc = smoothstep(0.99990, 0.99996, sunCos);
    behind += disc * vec3(1.0, 0.95, 0.88) * uSunPower * 25.0 * (0.5 + 0.5 * smoothstep(0.9999, 1.0, sunCos)) + moonSeen(dir);
  }
  t0 = max(t0, 0.0); t1 = min(t1, dist);
  vec3 through = vec3(1.0), glow = vec3(0.0);
  if (air && t1 > t0) {
    Cloud cloud = cloudAlong(dir, mu, dist);
    bool pending = cloud.cover > 0.0;
    float rp = rayleighPhase(sunCos), mp = miePhase(sunCos, 0.78), len = t1 - t0, last = t0;
    bool inside = uHeight < TOP - GROUND;
    // Little happens to light on its way across a street, so near ground needs few steps.
    int steps = inside && !open && !edge ? int(clamp(5.0 + 0.17 * dist, 5.0, 22.0)) : 22;
    for (int i = 1; i <= steps; i++) {
      float s = float(i) / float(steps), t = t0 + len * (inside ? s * s : s), dt = t - last, at = last + dt * 0.5;
      if (pending && cloud.at <= t) {
        glow += through * cloud.light * cloud.cover; through *= 1.0 - cloud.cover; pending = false;
      }
      float rr = sqrt(r * r + 2.0 * r * mu * at + at * at), h = rr - GROUND, sunMu = (r * dot(uUp, uSun) + at * sunCos) / rr;
      Air a = airAt(h); a.rayleigh *= thin; a.mie *= thin; a.extinction *= thin;
      vec3 fade = exp(-a.extinction * dt);
      vec3 light = (sunThrough(h, sunMu) * (a.rayleigh * rp + a.mie * mp) + manyScattered(h, sunMu) * (a.rayleigh + a.mie)) * uSunPower;
      light += vec3(0.10, 0.16, 0.30) * (a.rayleigh + a.mie) * (uMoonlight * 0.05 * smoothstep(-0.1, 0.3, dot(uUp, uMoon)) + 0.00004 * uSunPower);
      glow += through * light * (1.0 - fade) / max(a.extinction, vec3(1e-7));
      through *= fade; last = t;
    }
  }
  if (edge) { behind *= 1.0 - haze; through = vec3(1.0); glow *= 1.0 - seen.a * (1.0 - haze); }
  color = vec4(behind * through + glow, 1.0);
}`;

export const STARS_VERT = /* glsl */ `
in float size; in vec3 tint; out vec3 vTint;
uniform float uPixelRatio, uFaint;
void main() {
  vTint = tint * uFaint;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position * 1e6, 1.0);
  gl_PointSize = size * uPixelRatio;
}`;
export const STARS_FRAG = /* glsl */ `
in vec3 vTint; out vec4 color;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; color = vec4(vTint * exp(-3.5 * dot(q, q)), 1.0); }`;

export const DOWN_FRAG = /* glsl */ `
in vec2 vUv; out vec4 color;
uniform sampler2D uFrom; uniform vec2 uTexel; uniform float uCap;
vec3 tap(float x, float y) { return min(texture(uFrom, vUv + vec2(x, y) * uTexel).rgb, vec3(uCap)); }
void main() {
  vec3 c = tap(0.0, 0.0) * 4.0 + tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  color = vec4(c / 8.0, 1.0);
}`;
export const UP_FRAG = /* glsl */ `
in vec2 vUv; out vec4 color;
uniform sampler2D uFrom, uBelow; uniform vec2 uTexel;
vec3 tap(float x, float y) { return texture(uBelow, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = (tap(-2.0, 0.0) + tap(2.0, 0.0) + tap(0.0, -2.0) + tap(0.0, 2.0) + 2.0 * (tap(-1.0, 1.0) + tap(1.0, 1.0) + tap(-1.0, -1.0) + tap(1.0, -1.0))) / 12.0;
  color = vec4(texture(uFrom, vUv).rgb + c, 1.0);
}`;

/** Exposure, bloom and a filmic curve (after Khronos's neutral one), with dither against banding. */
export const FILM_FRAG = /* glsl */ `
in vec2 vUv; out vec4 color;
uniform sampler2D uFrom, uBloom, uGist; uniform float uExposure, uBloomShare, uAdapt;
/** Opens the iris in deep shade and closes it a little against a bright scene. */
float iris() {
  float sum = 0.0;
  for (int k = 0; k < 9; k++) sum += log(max(1e-4, dot(texture(uGist, vec2(k % 3, k / 3) * 0.3 + 0.2).rgb, vec3(0.3, 0.5, 0.2)) * uExposure));
  return mix(1.0, clamp(pow(0.17 / exp(sum / 9.0), 0.55), 0.75, 3.0), uAdapt);
}
vec3 film(vec3 c) {
  float low = min(c.r, min(c.g, c.b)), toe = low < 0.08 ? low - 6.25 * low * low : 0.04;
  c -= toe * 0.8;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.68) return c;
  float squeezed = 1.0 - 0.1024 / (peak + 0.32 - 0.68);
  c *= squeezed / peak;
  return mix(c, vec3(squeezed), 1.0 - 1.0 / (0.12 * (peak - squeezed) + 1.0));
}
void main() {
  vec3 c = mix(texture(uFrom, vUv).rgb, texture(uBloom, vUv).rgb, uBloomShare) * uExposure * iris();
  c *= 1.0 - 0.18 * pow(length(vUv - 0.5) * 1.35, 3.0);
  c = film(c);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  color = vec4(c + dither / 255.0, 1.0);
}`;
