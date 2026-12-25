import { HalfFloatType, LinearFilter, WebGLCubeRenderTarget, type ShaderMaterial } from "three";
import { pass, type Painter, type Uniforms } from "./atmosphere";
import { CLOUD_FACE_FRAG } from "./shaders/clouds";

const SIZE = 1024;

/** The broad shapes of the clouds drift too slowly to work out for every pixel, so one face of a cube map is repainted each frame. */
export class Weather {
  readonly map = new WebGLCubeRenderTarget(SIZE, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private readonly material: ShaderMaterial;
  private readonly face = { value: 0 };
  private painted = -Infinity;

  constructor(private readonly painter: Painter, uniforms: Uniforms) { this.material = pass(CLOUD_FACE_FRAG, { ...uniforms, uFace: this.face }); }

  /** `now` is in turns of the cloud cycle. After a leap in time all six faces are done at once. */
  update(now: number): void {
    const leap = Math.abs(now - this.painted) > 0.02;
    for (let k = 0; k < (leap ? 6 : 1); k++) {
      this.face.value = (this.face.value + 1) % 6;
      this.painter.paint(this.material, this.map, this.face.value);
    }
    this.painted = now;
  }

  dispose(): void { this.map.dispose(); this.material.dispose(); }
}
