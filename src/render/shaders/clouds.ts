/** Two copies of the clouds take turns, each fading out before the wind has torn it apart. */
const DRIFT = /* glsl */ `
uniform highp sampler3D uNoise;
uniform samplerCube uClimateMap;
uniform float uCloudTime;
/** Where the air now over \`dir\` came from, for one of the two copies; w is that copy's share. */
vec4 upwind(vec3 dir, float wind, int copy) {
  float turn = uCloudTime + 0.5 * float(copy), phase = fract(turn), a = -wind * (phase - 0.5) * 0.22, s = sin(a), c = cos(a);
  return vec4(vec3(c * dir.x + s * dir.z, dir.y, c * dir.z - s * dir.x) + floor(turn) * 0.37 + 0.71 * float(copy), 1.0 - abs(2.0 * phase - 1.0));
}
vec3 swirled(vec3 p) {
  vec3 q = p + (textureLod(uNoise, p * 0.31, 0.0).rgb - 0.5) * 0.16;
  return q + (textureLod(uNoise, q * 1.3 + 0.3, 0.0).gbr - 0.5) * 0.045;
}
`;

/** Cloud cover over a unit direction, in [0, 1]. Shared by the sky, which draws it, and the ground, which it shades. */
export const CLOUDS = /* glsl */ `
${DRIFT}
uniform samplerCube uCloudMap;
uniform float uCloudiness;
const float CLOUD_KM = 4.2;
/** Two layers at odds with each other hide the creases that magnified noise shows. */
float puffs(vec3 p) { return textureLod(uNoise, p, 0.0).a * 0.5 + textureLod(uNoise, vec3(0.8 * p.x + 0.6 * p.z, p.y, 0.8 * p.z - 0.6 * p.x).yzx * 1.27 + 0.4, 0.0).a * 0.5; }
float cloudCover(vec3 dir, float footprint) {
  vec2 field = textureLod(uCloudMap, dir, 0.0).rg; float n = field.r;
  if (footprint < 6.0 && n > field.g - 0.13) {
    float wind = textureLod(uClimateMap, dir, 0.0).b * 2.0 - 1.0, near = 1.0 - smoothstep(1.5, 6.0, footprint), nearest = 1.0 - smoothstep(0.15, 0.8, footprint);
    for (int k = 0; k < 2; k++) {
      vec4 from = upwind(dir, wind, k); vec3 q = swirled(from.xyz);
      n += from.w * near * ((puffs(q * 74.0) - 0.5) * 0.12 + (puffs(q * 260.0) - 0.5) * 0.07 + (nearest > 0.0 ? (puffs(q * 910.0) - 0.5) * 0.045 * nearest : 0.0));
    }
  }
  float need = field.g + (0.5 - uCloudiness) * 0.35;
  return smoothstep(need, need + 0.2, n);
}
`;

/** Paints one cube face with the broad shapes of the clouds, and how thick they must be there to show. */
export const CLOUD_FACE_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec2 vUv; out vec4 color;
${DRIFT}
uniform int uFace;
void main() {
  float s = vUv.x * 2.0 - 1.0, t = vUv.y * 2.0 - 1.0;
  vec3 rays[6] = vec3[6](vec3(1.0, -t, -s), vec3(-1.0, -t, s), vec3(s, 1.0, t), vec3(s, -1.0, -t), vec3(s, -t, 1.0), vec3(-s, -t, -1.0));
  vec3 dir = normalize(rays[uFace]); vec4 climate = textureLod(uClimateMap, dir, 0.0); float n = 0.0;
  for (int k = 0; k < 2; k++) {
    vec4 from = upwind(dir, climate.b * 2.0 - 1.0, k); vec3 q = swirled(from.xyz);
    n += from.w * (textureLod(uNoise, q * vec3(0.55, 0.9, 0.55), 0.0).r * 0.46 + textureLod(uNoise, q * 1.9, 0.0).g * 0.27 + textureLod(uNoise, q * 6.1, 0.0).b * 0.15 + textureLod(uNoise, q * 21.0, 0.0).a * 0.13);
  }
  // Two copies averaged are flatter than one, so stretch them back.
  n = 0.5 + (n - 0.5) * (1.0 + 0.4 * (1.0 - abs(4.0 * abs(fract(uCloudTime) - 0.5) - 1.0)));
  color = vec4(n, mix(0.64, 0.47, climate.a), 0.0, 1.0);
}`;
