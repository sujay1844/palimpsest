import {
  DataUtils, GLSL3, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget,
  type IUniform, type Texture, type WebGLRenderer,
} from "three";
import { AMBIENT_FRAG, QUAD_VERT, SCATTER_FRAG, TRANSMITTANCE_FRAG } from "./shaders/atmosphere";
import { times, type Vec } from "./vec";

/** The planet's radius and the top of its air, in km. */
const GROUND = 1000, TOP = 1048;

export type Uniforms = Record<string, IUniform>;

/** Draws full-screen passes. */
export class Painter {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));

  constructor(readonly renderer: WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  paint(material: ShaderMaterial, target: WebGLRenderTarget | null, face = 0): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target, face);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void { this.quad.geometry.dispose(); }
}

export const pass = (fragmentShader: string, uniforms: Uniforms = {}, blend: Partial<ShaderMaterial> = {}): ShaderMaterial => {
  const material = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: QUAD_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  return Object.assign(material, blend);
};

export const target = (size: Vector2): WebGLRenderTarget =>
  new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });

export interface AirTables { uTransmittance: IUniform<Texture>; uScatter: IUniform<Texture>; uAmbient: IUniform<Texture> }

/** Reads a painted table back, for looking light up on the page. Coordinates run from 0 to 1. */
function reader(renderer: WebGLRenderer, table: WebGLRenderTarget): (u: number, v: number) => Vec {
  const { width, height } = table, raw = new Uint16Array(width * height * 4);
  renderer.readRenderTargetPixels(table, 0, 0, width, height, raw);
  const texel = (x: number, y: number, k: number) => DataUtils.fromHalfFloat(raw[(Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))) * 4 + k]!);
  return (u, v) => {
    const x = u * width - 0.5, y = v * height - 0.5, i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j;
    return [0, 1, 2].map((k) => (texel(i, j, k) * (1 - s) + texel(i + 1, j, k) * s) * (1 - t) + (texel(i, j + 1, k) * (1 - s) + texel(i + 1, j + 1, k) * s) * t) as Vec;
  };
}

/** Sunlight and shade at a height in km under a sun `mu` above the horizon: the shader's `sunThrough` and `shadeLight`, for the page. */
export type LightAt = (km: number, mu: number) => { sun: Vec; shade: Vec };

/** The air never changes, so its light tables are painted once. */
export function paintAir(painter: Painter): { uniforms: AirTables; lightAt: LightAt; dispose: () => void } {
  const targets = [new Vector2(256, 64), new Vector2(32, 32), new Vector2(64, 16)].map(target);
  const [through, scatter, ambient] = targets as [WebGLRenderTarget, WebGLRenderTarget, WebGLRenderTarget];
  const uniforms: AirTables = { uTransmittance: { value: through.texture }, uScatter: { value: scatter.texture }, uAmbient: { value: ambient.texture } };
  const passes: [string, WebGLRenderTarget, Uniforms][] = [
    [TRANSMITTANCE_FRAG, through, {}], [SCATTER_FRAG, scatter, { uTransmittance: uniforms.uTransmittance }],
    [AMBIENT_FRAG, ambient, { uTransmittance: uniforms.uTransmittance, uScatter: uniforms.uScatter }]];
  for (const [frag, to, needs] of passes) {
    const material = pass(frag, needs);
    painter.paint(material, to);
    material.dispose();
  }
  const sunTable = reader(painter.renderer, through), skyTable = reader(painter.renderer, ambient);
  const lightAt: LightAt = (km, mu) => {
    const r = GROUND + Math.max(0, km), horizon = -Math.sqrt(Math.max(0, 1 - (GROUND / r) ** 2)), m = Math.max(mu, horizon), rho = Math.sqrt(Math.max(0, r * r - GROUND * GROUND));
    const d = -r * m + Math.sqrt(Math.max(0, r * r * (m * m - 1) + TOP * TOP)), rim = Math.sqrt(TOP * TOP - GROUND * GROUND), t = Math.max(0, Math.min(1, (mu - horizon + 0.008) / 0.016)), risen = t * t * (3 - 2 * t);
    const sun = times(sunTable((d - (TOP - r)) / (rho + rim - (TOP - r)), rho / rim), risen), sky = skyTable(mu * 0.5 + 0.5, Math.max(0.02, Math.min(0.98, km / 12))), grey = sky[0] * 0.3 + sky[1] * 0.5 + sky[2] * 0.2;
    const pale = [0.92, 1, 1.12], bounce = [0.055, 0.06, 0.04];
    return { sun, shade: sky.map((s, k) => (s * 0.4 + pale[k]! * grey * 0.6) * 1.7 + sun[k]! * Math.max(0, mu) * bounce[k]!) as Vec };
  };
  return { uniforms, lightAt, dispose: () => targets.forEach((t) => t.dispose()) };
}
