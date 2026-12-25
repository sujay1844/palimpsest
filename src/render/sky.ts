import {
  AdditiveBlending, BufferGeometry, DepthTexture, Float32BufferAttribute, FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix4, Points, ShaderMaterial, Vector2,
  WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from "three";
import { Rng } from "../core/rng";
import { pass, target, type Painter, type Uniforms } from "./atmosphere";
import { DOWN_FRAG, FILM_FRAG, SKY_FRAG, SKY_VERT, STARS_FRAG, STARS_VERT, UP_FRAG } from "./shaders/sky";

const BLOOM_LEVELS = 6;

/** Everything drawn after the land: air, clouds, sun, bloom and film. */
export class Darkroom {
  readonly scene: WebGLRenderTarget;
  private readonly lit: WebGLRenderTarget;
  private readonly down: WebGLRenderTarget[];
  private readonly up: WebGLRenderTarget[];
  private readonly sky: ShaderMaterial;
  private readonly shrink: ShaderMaterial;
  private readonly grow: ShaderMaterial;
  private readonly film: ShaderMaterial;

  constructor(private readonly painter: Painter, uniforms: Uniforms) {
    const one = new Vector2(1, 1), depthTexture = new DepthTexture(1, 1, FloatType);
    this.scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthTexture, minFilter: LinearFilter, magFilter: LinearFilter });
    this.lit = target(one);
    this.down = Array.from({ length: BLOOM_LEVELS }, () => target(one));
    this.up = Array.from({ length: BLOOM_LEVELS - 1 }, () => target(one));
    this.sky = pass(SKY_FRAG, { ...uniforms, uScene: { value: this.scene.texture }, uDepth: { value: depthTexture }, uUnproject: { value: new Matrix4() }, uDepthMap: { value: new Vector2() }, uClear: { value: 0 } });
    this.sky.vertexShader = SKY_VERT;
    this.shrink = pass(DOWN_FRAG, { uFrom: { value: null }, uTexel: { value: new Vector2() }, uCap: { value: 90 } });
    this.grow = pass(UP_FRAG, { uFrom: { value: null }, uBelow: { value: null }, uTexel: { value: new Vector2() } });
    this.film = pass(FILM_FRAG, { uFrom: { value: this.lit.texture }, uBloom: { value: this.up[0]!.texture }, uExposure: { value: 1 }, uBloomShare: { value: 0.035 }, uGist: { value: this.down[BLOOM_LEVELS - 1]!.texture }, uAdapt: { value: 0 } });
  }

  resize(width: number, height: number): void {
    this.scene.setSize(width, height);
    this.lit.setSize(width, height);
    const size = (k: number) => [Math.max(1, width >> (k + 1)), Math.max(1, height >> (k + 1))] as const;
    this.down.forEach((t, k) => t.setSize(...size(k)));
    this.up.forEach((t, k) => t.setSize(...size(k)));
  }

  develop(camera: PerspectiveCamera, exposure: number, adapt: number): void {
    const { painter, sky, shrink, grow, film } = this, tall = Math.tan((camera.fov * Math.PI) / 360), p = camera.projectionMatrix.elements;
    sky.uniforms.uUnproject!.value.copy(camera.matrixWorld).multiply(new Matrix4().set(tall * camera.aspect, 0, 0, 0, 0, tall, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1));
    sky.uniforms.uDepthMap!.value.set(p[10]!, p[14]!);
    sky.uniforms.uClear!.value = camera.reversedDepth ? 0 : 1;
    painter.paint(sky, this.lit);
    let from = this.lit;
    for (const to of this.down) {
      shrink.uniforms.uFrom!.value = from.texture;
      shrink.uniforms.uTexel!.value.set(1 / from.width, 1 / from.height);
      painter.paint(shrink, to);
      from = to;
    }
    for (let k = this.up.length - 1; k >= 0; k--) {
      const below = k === this.up.length - 1 ? this.down[k + 1]! : this.up[k + 1]!;
      grow.uniforms.uFrom!.value = this.down[k]!.texture;
      grow.uniforms.uBelow!.value = below.texture;
      grow.uniforms.uTexel!.value.set(1 / below.width, 1 / below.height);
      painter.paint(grow, this.up[k]!);
    }
    film.uniforms.uExposure!.value = exposure;
    film.uniforms.uAdapt!.value = adapt;
    painter.paint(film, null);
  }

  dispose(): void {
    [this.scene, this.lit, ...this.down, ...this.up].forEach((t) => t.dispose());
    [this.sky, this.shrink, this.grow, this.film].forEach((m) => m.dispose());
  }
}

/** Fixed stars with a faint band of distant ones, sized and coloured like a real sky: mostly dim, a few bright. */
export function createStars(seed: string, renderer: WebGLRenderer): Points<BufferGeometry, ShaderMaterial> {
  const rng = new Rng(`${seed}/stars`), position: number[] = [], size: number[] = [], tint: number[] = [], pole = rng.unitVector();
  for (let k = 0; k < 9000; k++) {
    const d = rng.unitVector(), band = d[0] * pole[0] + d[1] * pole[1] + d[2] * pole[2], milky = k > 3600;
    if (milky && Math.abs(band) > 0.13 * Math.abs(rng.normal())) continue;
    const bright = milky ? 0.02 + 0.03 * rng.next() : 0.05 + 1.3 * rng.next() ** 9, warm = rng.next();
    position.push(...d);
    size.push(1.7 + 1.9 * Math.min(1, bright));
    tint.push(bright * (0.75 + 0.35 * warm), bright * 0.88, bright * (1.12 - 0.42 * warm));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("size", new Float32BufferAttribute(size, 1));
  geometry.setAttribute("tint", new Float32BufferAttribute(tint, 3));
  const stars = new Points(geometry, new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: STARS_VERT, fragmentShader: STARS_FRAG, uniforms: { uPixelRatio: { value: renderer.getPixelRatio() }, uFaint: { value: 1 } },
    blending: AdditiveBlending, depthWrite: false, depthTest: false,
  }));
  stars.frustumCulled = false;
  stars.renderOrder = -10;
  return stars;
}
