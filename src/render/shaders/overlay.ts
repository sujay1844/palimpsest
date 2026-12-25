/** Colours laid over the land one grid cell at a time, with the cells' own shapes hidden behind wandering borders. */
export const OVERLAY = /* glsl */ `
uniform samplerCube uCellMap;
uniform highp sampler2D uCells, uCellColours;
uniform float uOverlay, uPixel;
const int ROW = 512;
int cellAt(vec3 dir) { vec3 c = floor(texture(uCellMap, dir).rgb * 255.0 + 0.5); return int(c.r + c.g * 256.0 + c.b * 65536.0); }
vec4 cellPart(int cell, int part) { return texelFetch(uCells, ivec2((cell % ROW) * 3 + part, cell / ROW), 0); }
vec4 cellColour(int cell) { return texelFetch(uCellColours, ivec2(cell % ROW, cell / ROW), 0); }

void around(int cell, out int ids[7]) {
  vec4 a = cellPart(cell, 0), b = cellPart(cell, 1), c = cellPart(cell, 2);
  ids = int[7](cell, int(a.w), int(b.x), int(b.y), int(b.z), int(b.w), int(c.x));
}
vec3 overlaid(vec3 albedo, vec3 dir, float dist) {
  int ids[7]; float weight[7]; vec4 tint[7];
  int home = cellAt(dir); float best = -1.0;
  around(home, ids);
  for (int k = 0; k < 7; k++) if (ids[k] >= 0) { float d = dot(cellPart(ids[k], 0).xyz, dir); if (d > best) { best = d; home = ids[k]; } }
  if (home != ids[0]) around(home, ids);
  float all = 0.0;
  for (int k = 0; k < 7; k++) {
    weight[k] = 0.0; tint[k] = vec4(0.0);
    if (ids[k] < 0) continue;
    vec3 away = cellPart(ids[k], 0).xyz - dir;
    float q = max(0.0, 1.0 - dot(away, away) / (CELL * CELL * 2.6));
    weight[k] = q * q; tint[k] = cellColour(ids[k]); all += weight[k];
  }
  float first = 0.0, second = 0.0; vec4 colour = vec4(0.0);
  for (int k = 0; k < 7; k++) {
    float sum = 0.0; bool seen = false;
    for (int j = 0; j < 7; j++) if (tint[j] == tint[k]) { sum += weight[j]; seen = seen || j < k; }
    if (seen) continue;
    if (sum > first) { second = first; first = sum; colour = tint[k]; } else second = max(second, sum);
  }
  float margin = (first - second) / all, wide = max(0.07, 2.2 * dist * uPixel / (CELL * 1e6));
  float line = 1.0 - smoothstep(wide * 0.5, wide, margin), glow = 1.0 - smoothstep(0.0, 0.75, margin);
  vec3 ink = colour.rgb * colour.rgb;
  ink = mix(ink * (1.0 - 0.25 * glow), ink * 0.22, line);
  return mix(albedo, ink * 0.6, colour.a * uOverlay * (0.62 + 0.18 * glow + 0.2 * line));
}
`;
