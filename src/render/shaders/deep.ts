import { AIR, LIGHT } from "./atmosphere";
import { CLOUDS } from "./clouds";

/** The old globe is painted over the new one whatever their depths, and lies low enough for the clouds to pass above it. */
export const DEEP_VERT = /* glsl */ `
in float before, after, seam;
uniform vec3 uCamera; uniform float uBlend;
out vec3 vUp, vRel; out float vHeight, vSeam;
void main() {
  vHeight = mix(before, after, uBlend); vUp = position; vSeam = seam;
  vRel = position * 1.0e6 - uCamera;
  gl_Position = projectionMatrix * viewMatrix * vec4(vRel, 1.0);
}`;

export const DEEP_FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
${AIR}
${LIGHT}
${CLOUDS}
uniform vec3 uSun; uniform float uSunPower, uShown, uSeconds;
in vec3 vUp, vRel; in float vHeight, vSeam;
out vec4 color;
void main() {
  if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uShown) discard;
  vec3 up = normalize(vUp), view = normalize(vRel);
  vec4 broad = texture(uNoise, up * 6.0), mid = texture(uNoise, up * 21.0), fine = texture(uNoise, up * 77.0);
  float rough = (broad.r - 0.5) * 1.2 + (mid.g - 0.5) * 1.1 + (fine.b - 0.5) * 0.8, height = vHeight + 50.0 + rough * (110.0 + 0.45 * abs(vHeight)) * smoothstep(-4200.0, -1200.0, vHeight), cold = abs(up.y) + (mid.r - 0.5) * 0.14 + max(0.0, height) * 6e-5;
  vec3 a = dFdx(vRel), b = dFdy(vRel), n = up;
  vec3 r1 = cross(b, up), r2 = cross(up, a); float det = dot(a, r1);
  if (abs(det) > 0.0) n = normalize(up - 7.0 * sign(det) * (dFdx(height) * r1 + dFdy(height) * r2) / abs(det) * step(0.0, height));
  float mu = dot(up, uSun);
  vec3 sun = sunThrough(max(0.0, height) * 1e-3, mu) * uSunPower, sky = shadeLight(0.0, mu) * uSunPower, albedo;
  sun *= 1.0 - 0.6 * cloudCover(normalize(up * 1000.0 + uSun * 6.0), 3.0);
  if (height < 0.0) {
    albedo = mix(vec3(0.05, 0.16, 0.19), vec3(0.006, 0.026, 0.062), smoothstep(0.0, 2600.0, -height));
    albedo = mix(albedo, vec3(0.62, 0.68, 0.74), smoothstep(0.93, 0.97, cold));
    n = up;
  } else {
    float dry = smoothstep(0.16, 0.34, abs(up.y) + (broad.g - 0.5) * 0.3) * smoothstep(0.62, 0.42, abs(up.y) + (broad.b - 0.5) * 0.3);
    albedo = mix(vec3(0.05, 0.088, 0.03), vec3(0.30, 0.215, 0.115), dry) * (0.75 + 0.5 * mid.a);
    albedo = mix(albedo, vec3(0.20, 0.165, 0.13), smoothstep(700.0, 2400.0, height));
    albedo = mix(albedo, vec3(0.70, 0.74, 0.79), max(smoothstep(0.80, 0.90, cold), smoothstep(3300.0, 4600.0, height)));
  }
  vec3 lit = albedo / PI * (sun * max(0.0, dot(n, uSun)) + sky);
  if (height < 0.0) { float k = max(0.0, dot(n, normalize(uSun - view))); lit += sun * 0.02 * pow(k, 90.0); }
  // Where plates part or meet, the seam glows.
  float heat = smoothstep(0.5, 0.8, vSeam + (fine.r - 0.5) * 0.35) * (0.7 + 0.3 * sin(uSeconds * 1.7 + broad.a * 40.0));
  lit = mix(lit, vec3(1.0, 0.2, 0.03) * mix(0.75, 0.3, smoothstep(0.1, -0.1, mu)), heat * 0.75);
  color = vec4(lit, 1.0);
}`;
