/** Air and light. Distances here are in kilometres. After Bruneton (transmittance) and Hillaire (multiple scattering). */
export const AIR = /* glsl */ `
#define PI 3.14159265359
const float GROUND = 1000.0, TOP = 1048.0;
const float RAYLEIGH_KM = 5.0, MIE_KM = 0.9;
const vec3 RAYLEIGH = vec3(4.4, 12.9, 29.5) * 1.5e-3;
const float MIE = 2.6e-3, MIE_ABSORB = 0.6e-3;
const vec3 OZONE = vec3(0.650, 1.881, 0.085) * 2.0e-3;

struct Air { vec3 rayleigh; float mie; vec3 extinction; };
Air airAt(float h) {
  float r = exp(-max(h, 0.0) / RAYLEIGH_KM), m = exp(-max(h, 0.0) / MIE_KM), o = max(0.0, 1.0 - abs(h - 16.0) / 9.0);
  Air a;
  a.rayleigh = RAYLEIGH * r; a.mie = MIE * m;
  a.extinction = a.rayleigh + (MIE + MIE_ABSORB) * m + OZONE * o;
  return a;
}
/** Distance along a ray from radius r, with direction cosine mu, to a sphere; negative when it misses. */
float reach(float r, float mu, float sphere, float side) {
  float b = r * mu, c = (r - sphere) * (r + sphere), d = b * b - c;
  if (d < 0.0) return -1.0;
  return -b + side * sqrt(d);
}
const float H = 313.53469; // sqrt(TOP^2 - GROUND^2)
vec2 airToUv(float h, float mu) {
  float r = GROUND + clamp(h, 0.0, TOP - GROUND), rho = sqrt(max(0.0, (r - GROUND) * (r + GROUND)));
  float d = max(0.0, reach(r, mu, TOP, 1.0)), dMin = TOP - r, dMax = rho + H;
  return vec2((d - dMin) / (dMax - dMin), rho / H);
}
void uvToAir(vec2 uv, out float r, out float mu) {
  float rho = H * uv.y;
  r = sqrt(rho * rho + GROUND * GROUND);
  float dMin = TOP - r, dMax = rho + H, d = dMin + uv.x * (dMax - dMin);
  mu = d == 0.0 ? 1.0 : clamp((H * H - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0);
}
float rayleighPhase(float c) { return 0.0596831 * (1.0 + c * c); }
float miePhase(float c, float g) {
  float k = 0.1193662 * (1.0 - g * g) / (2.0 + g * g);
  return k * (1.0 + c * c) / pow(max(1e-4, 1.0 + g * g - 2.0 * g * c), 1.5);
}
`;

/** Lookups into the precomputed tables. */
export const LIGHT = /* glsl */ `

uniform sampler2D uTransmittance, uScatter, uAmbient;
/** Sunlight left after crossing the air, including the planet's own shadow with a soft edge. */
vec3 sunThrough(float h, float mu) {
  h = max(h, 0.0);
  float r = GROUND + h, horizon = -sqrt(max(0.0, 1.0 - (GROUND / r) * (GROUND / r)));
  return texture(uTransmittance, airToUv(h, max(mu, horizon))).rgb * smoothstep(horizon - 0.008, horizon + 0.008, mu);
}
vec3 manyScattered(float h, float mu) { return texture(uScatter, vec2(mu * 0.5 + 0.5, clamp(h / (TOP - GROUND), 0.0, 1.0))).rgb; }
vec3 skyLight(float h, float mu) { return texture(uAmbient, vec2(mu * 0.5 + 0.5, clamp(h / 12.0, 0.02, 0.98))).rgb; }
/** What fills the shade: skylight as an adapted eye sees it, less blue than it measures, and light thrown back by the ground. */
vec3 shadeLight(float h, float mu) {
  vec3 sky = skyLight(h, mu); float grey = dot(sky, vec3(0.3, 0.5, 0.2));
  return mix(sky, vec3(0.92, 1.0, 1.12) * grey, 0.6) * 1.7 + sunThrough(h, mu) * max(0.0, mu) * vec3(0.055, 0.06, 0.04);
}
`;

export const QUAD_VERT = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const TRANSMITTANCE_FRAG = /* glsl */ `
in vec2 vUv; out vec4 color;
${AIR}
void main() {
  float r, mu; uvToAir((vUv * vec2(256.0, 64.0) - 0.5) / vec2(255.0, 63.0), r, mu);
  float far = reach(r, mu, TOP, 1.0); vec3 depth = vec3(0.0);
  for (int i = 0; i < 64; i++) {
    float t = (float(i) + 0.5) / 64.0 * far;
    depth += airAt(sqrt(r * r + 2.0 * r * mu * t + t * t) - GROUND).extinction * far / 64.0;
  }
  color = vec4(exp(-depth), 1.0);
}`;

export const SCATTER_FRAG = /* glsl */ `
in vec2 vUv; out vec4 color;
${AIR}
uniform sampler2D uTransmittance;
vec3 sun(float h, float mu) {
  float r = GROUND + h, horizon = -sqrt(max(0.0, 1.0 - (GROUND / r) * (GROUND / r)));
  return texture(uTransmittance, airToUv(h, max(mu, horizon))).rgb * smoothstep(horizon - 0.02, horizon + 0.02, mu);
}
void main() {
  float sunMu = ((vUv.x * 32.0 - 0.5) / 31.0) * 2.0 - 1.0, h0 = max(0.01, (vUv.y * 32.0 - 0.5) / 31.0 * (TOP - GROUND)), r = GROUND + h0;
  vec3 sunDir = vec3(sqrt(max(0.0, 1.0 - sunMu * sunMu)), sunMu, 0.0), once = vec3(0.0), again = vec3(0.0);
  for (int i = 0; i < 64; i++) {
    float z = 1.0 - (float(i) + 0.5) / 32.0, a = float(i) * 2.399963, s = sqrt(1.0 - z * z);
    vec3 dir = vec3(s * cos(a), z, s * sin(a));
    float ground = reach(r, z, GROUND, -1.0), far = ground > 0.0 && z < 0.0 ? ground : reach(r, z, TOP, 1.0), dt = far / 24.0;
    vec3 through = vec3(1.0);
    for (int k = 0; k < 24; k++) {
      vec3 p = vec3(0.0, r, 0.0) + dir * (float(k) + 0.5) * dt;
      float len = length(p), h = len - GROUND; Air air = airAt(h);
      vec3 fade = exp(-air.extinction * dt), lit = air.rayleigh + air.mie, share = (1.0 - fade) / max(air.extinction, vec3(1e-7));
      once += through * lit * sun(h, dot(p, sunDir) / len) * share / (4.0 * PI) / 64.0;
      again += through * lit * share / 64.0;
      through *= fade;
    }
    if (ground > 0.0 && z < 0.0) {
      vec3 p = vec3(0.0, r, 0.0) + dir * far; float mu = dot(normalize(p), sunDir);
      once += through * sun(0.0, mu) * max(0.0, mu) * 0.2 / PI / 64.0;
    }
  }
  color = vec4(once / (1.0 - min(again, vec3(0.95))), 1.0);
}`;

/** Light a flat surface receives from the whole sky. */
export const AMBIENT_FRAG = /* glsl */ `
in vec2 vUv; out vec4 color;
${AIR}
${LIGHT}
void main() {
  float sunMu = ((vUv.x * 64.0 - 0.5) / 63.0) * 2.0 - 1.0, h0 = vUv.y * 12.0, r = GROUND + h0;
  vec3 sunDir = vec3(sqrt(max(0.0, 1.0 - sunMu * sunMu)), sunMu, 0.0), sum = vec3(0.0);
  for (int i = 0; i < 48; i++) {
    float z = sqrt(1.0 - (float(i) + 0.5) / 48.0), a = float(i) * 2.399963, s = sqrt(1.0 - z * z);
    vec3 dir = vec3(s * cos(a), z, s * sin(a)), through = vec3(1.0); float dt = reach(r, z, TOP, 1.0) / 20.0, c = dot(dir, sunDir);
    for (int k = 0; k < 20; k++) {
      vec3 p = vec3(0.0, r, 0.0) + dir * (float(k) + 0.5) * dt; float len = length(p), h = len - GROUND, mu = dot(p, sunDir) / len; Air air = airAt(h);
      vec3 fade = exp(-air.extinction * dt), light = sunThrough(h, mu) * (air.rayleigh * rayleighPhase(c) + air.mie * miePhase(c, 0.76))
        + manyScattered(h, mu) * (air.rayleigh + air.mie);
      sum += through * light * (1.0 - fade) / max(air.extinction, vec3(1e-7));
      through *= fade;
    }
  }
  color = vec4(sum * PI / 48.0, 1.0);
}`;
