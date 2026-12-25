/** Streets, ploughland, roads and lamplight, all as they were in the year on show. */
export const WORKS = /* glsl */ `
uniform highp sampler2DArray uPlots; uniform highp sampler2D uTowns; uniform float uYearCode;
const int TOWN_ROW = 128;
struct Town { vec3 site; float streets, fields; };
Town townOf(vec2 id) {
  int n = int(id.x + id.y * 256.0) - 1;
  if (n < 0) return Town(vec3(0.0, 1.0, 0.0), 0.0, 0.0);
  vec4 a = texelFetch(uTowns, ivec2((n % TOWN_ROW) * 2, n / TOWN_ROW), 0), b = texelFetch(uTowns, ivec2((n % TOWN_ROW) * 2 + 1, n / TOWN_ROW), 0);
  return Town(a.xyz, a.w, b.x);
}
/** Of the two towns nearest a spot, the living one with the better claim to it. */
bool townNear(vec2 at, float layer, vec3 up, out Town t) {
  vec4 id = floor(texture(uPlots, vec3(at, layer)) * 255.0 + 0.5);
  t = townOf(id.xy); Town other = townOf(id.zw);
  if (other.streets > 0.0 && distance(up, other.site) * t.fields < distance(up, t.site) * other.fields) t = other;
  return t.streets > 0.0;
}
float chance(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

vec3 crop(float luck, float ripe) {
  vec3 grain = mix(vec3(0.085, 0.135, 0.035), vec3(0.235, 0.185, 0.075), ripe);
  return luck < 0.42 ? grain : luck < 0.62 ? vec3(0.07, 0.115, 0.035) : luck < 0.76 ? vec3(0.135, 0.098, 0.062) : luck < 0.93 ? vec3(0.105, 0.14, 0.05) : vec3(0.17, 0.16, 0.075);
}
/** Blocks of land, each cut into strips running its own way, with hedges and lanes between them. \`pixel\` is the size of one, in metres. */
vec3 ploughland(vec2 q, float pixel, float ripe) {
  q += vec2(sin(q.y / 610.0 + 1.7), sin(q.x / 540.0)) * 70.0;
  float row = floor(q.y / 330.0); q.x += chance(vec2(row, 7.0)) * 400.0;
  vec2 cell = vec2(floor(q.x / 430.0), row), f = q - (cell + 0.5) * vec2(430.0, 330.0);
  float turn = chance(cell + 3.1), a = turn < 0.45 ? 0.0 : turn < 0.85 ? 1.5708 : 0.7, across = f.x * cos(a) + f.y * sin(a), wide = 26.0 + 44.0 * chance(cell + 9.7);
  float strip = floor(across / wide), blur = smoothstep(0.25, 1.3, pixel / wide), rough = smoothstep(25.0, 130.0, pixel);
  vec3 one = crop(chance(cell * 17.0 + strip), ripe) * (0.85 + 0.3 * chance(cell * 5.0 + strip * 3.0)), many = crop(chance(cell + 21.0), ripe) * 0.6 + vec3(0.13, 0.125, 0.05) * 0.4;
  float furrow = 0.5 + 0.5 * sin(across * 2.1); one *= 1.0 - 0.22 * furrow * (1.0 - smoothstep(0.4, 1.6, pixel));
  vec2 edge = vec2(215.0, 165.0) - abs(f); float hedge = 1.0 - smoothstep(2.0 + pixel * 0.5, 4.5 + pixel, min(edge.x, edge.y));
  vec3 land = mix(one, many, blur);
  land = mix(land, vec3(0.035, 0.06, 0.02), hedge * (1.0 - smoothstep(20.0, 90.0, pixel)) * 0.85);
  return mix(land, vec3(0.135, 0.132, 0.052), rough);
}
`;
