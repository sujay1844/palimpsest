/** Sunlight blocked by things standing nearby, from two maps: a sharp one underfoot and a broad one beyond. */
export const SHADOW = /* glsl */ `
uniform highp sampler2DShadow uShadowNear, uShadowFar;
uniform mat4 uShadowNearFrom, uShadowFarFrom;
uniform float uShadows;
float inShade(highp sampler2DShadow map, vec3 at, float texel) {
  float lit = 0.0;
  for (int k = 0; k < 5; k++) {
    float a = float(k) * 2.39996 + 0.5, r = sqrt((float(k) + 0.5) / 5.0) * 1.8;
    lit += texture(map, vec3(at.xy + vec2(cos(a), sin(a)) * r * texel, at.z));
  }
  return lit / 5.0;
}
/** Share of direct sun reaching a point given relative to the eye, in metres. */
float sunlit(vec3 rel, vec3 n) {
  if (uShadows < 0.01) return 1.0;
  float dist = length(rel), lit = 1.0;
  vec3 near = (uShadowNearFrom * vec4(rel + n * 0.12, 1.0)).xyz, far = (uShadowFarFrom * vec4(rel + n * 1.2, 1.0)).xyz;
  vec3 e = abs(near - 0.5), f = abs(far - 0.5);
  float nearness = 1.0 - smoothstep(0.42, 0.49, max(e.x, max(e.y, e.z))), farness = 1.0 - smoothstep(0.3, 0.49, max(f.x, max(f.y, f.z)));
  if (farness > 0.0) lit = mix(1.0, inShade(uShadowFar, far, 1.0 / 2048.0), farness);
  if (nearness > 0.0) lit = mix(lit, inShade(uShadowNear, near, 1.0 / 2048.0), nearness);
  return mix(1.0, lit, uShadows);
}
`;
