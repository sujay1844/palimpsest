import { DepthTexture, FloatType, GreaterEqualCompare, LessEqualCompare, LinearFilter, Matrix4, OrthographicCamera, Vector3, WebGLRenderTarget, type Object3D, type Scene, type WebGLRenderer } from "three";
import type { CameraInfo } from "./index";
import { along, dot, length, times, type Vec } from "./vec";
import type { Vegetation } from "./vegetation";

const SIZE = 2048, DEPTH = 1.6;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** `drawn` maps points relative to where the camera was, `from` points relative to where it is now. */
interface ShadowMap { reach: number; camera: OrthographicCamera; target: WebGLRenderTarget; drawn: Matrix4; from: Matrix4; at: Vec; sun: Vec; age: number }

/** Two sun's-eye views of whatever stands near the camera. The land itself is left out: it only receives. */
export class Shadows {
  readonly uniforms;
  private readonly maps: ShadowMap[];
  private readonly fit = new Matrix4();

  constructor(private readonly renderer: WebGLRenderer) {
    const reversed = renderer.capabilities.reversedDepthBuffer;
    this.fit.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, reversed ? 1 : 0.5, reversed ? 0 : 0.5, 0, 0, 0, 1);
    this.maps = [70, 800].map((reach): ShadowMap => {
      const depthTexture = new DepthTexture(SIZE, SIZE, FloatType);
      Object.assign(depthTexture, { compareFunction: reversed ? GreaterEqualCompare : LessEqualCompare, minFilter: LinearFilter, magFilter: LinearFilter });
      return { reach, camera: new OrthographicCamera(-reach, reach, reach, -reach, 0, 2 * DEPTH * reach + 400), target: new WebGLRenderTarget(SIZE, SIZE, { depthTexture }), drawn: new Matrix4(), from: new Matrix4(), at: [0, 0, 0], sun: [0, 0, 0], age: 0 };
    });
    this.maps.forEach((m) => renderer.initRenderTarget(m.target));
    const [near, far] = this.maps as [ShadowMap, ShadowMap];
    this.uniforms = {
      uShadowNear: { value: near.target.depthTexture as DepthTexture | null }, uShadowFar: { value: far.target.depthTexture as DepthTexture | null }, uShadowNearFrom: { value: near.from }, uShadowFarFrom: { value: far.from }, uShadows: { value: 0 }, uCasting: { value: false },
    };
  }

  /** Has both maps redrawn over the next two frames. */
  spoil(): void { this.maps.forEach((m) => { m.age = 1e6; }); }

  /** Redraws whichever map has gone stale, at most one a frame; the other is only slid along with the camera. */
  update(scene: Scene, hidden: Object3D[], plants: Vegetation, { sun, up, position, aboveGround }: CameraInfo, wrap: Vec): void {
    this.uniforms.uShadows.value = clamp((dot(sun, up) - 0.01) / 0.05) * clamp((900 - aboveGround) / 500);
    if (this.uniforms.uShadows.value <= 0) return;
    const moved = (m: ShadowMap) => Math.max(length(along(position, m.at, -1)) / (m.reach * 0.03), length(along(sun, m.sun, -1)) / 0.002, ++m.age / 40);
    const [worst, stale] = this.maps.map((m, k) => [k, moved(m)] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
    if (stale > 1) this.draw(this.maps[worst]!, worst ? "far" : "near", scene, hidden, plants, sun, up, position, wrap, aboveGround);
    this.maps.forEach((m) => m.from.copy(m.drawn).multiply(new Matrix4().makeTranslation(...along(position, m.at, -1))));
  }

  private draw(map: ShadowMap, which: "near" | "far", scene: Scene, hidden: Object3D[], plants: Vegetation, sun: Vec, up: Vec, position: Vec, wrap: Vec, aboveGround: number): void {
    const { reach, camera, target } = map, { uShadowNear, uShadowFar, uCasting } = this.uniforms;
    hidden.forEach((o) => { o.visible = false; });
    plants.cast(which);
    // A map cannot be read while it is being drawn.
    uShadowNear.value = uShadowFar.value = null;
    uCasting.value = true;
    camera.up.set(...up);
    // Centred on the ground below, where the shadows fall.
    const middle = times(up, -aboveGround);
    camera.position.set(...along(middle, sun, DEPTH * reach + 200));
    camera.lookAt(...middle);
    camera.updateMatrixWorld();
    // Move in whole texels against the ground, or edges would crawl as the camera walks.
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), top = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1), texel = (2 * reach) / SIZE;
    const eye = new Vector3(...wrap), slip = (axis: Vector3) => { const d = eye.dot(axis); return d - Math.floor(d / texel) * texel; };
    camera.position.addScaledVector(right, -slip(right)).addScaledVector(top, -slip(top));
    camera.updateMatrixWorld();
    this.renderer.setRenderTarget(target);
    this.renderer.render(scene, camera);
    map.drawn.copy(this.fit).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    Object.assign(map, { at: position, sun, age: 0 });
    uShadowNear.value = this.maps[0]!.target.depthTexture;
    uShadowFar.value = this.maps[1]!.target.depthTexture;
    uCasting.value = false;
    plants.uncast(aboveGround);
    hidden.forEach((o) => { o.visible = true; });
  }

  dispose(): void { this.maps.forEach((m) => m.target.dispose()); }
}
