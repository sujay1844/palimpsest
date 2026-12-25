import { AlwaysDepth, BufferAttribute, BufferGeometry, GLSL3, Int16BufferAttribute, Mesh, ShaderMaterial, Uint32BufferAttribute } from "three";
import { neighbours, type Tectonics } from "../sim/tectonics";
import type { View } from "./index";
import { DEEP_FRAG, DEEP_VERT } from "./shaders/deep";

const FADE_SECONDS = 0.9, LOWEST = 250_000;

/** The planet as it was while its continents drifted, drawn over the finished one whenever the clock runs that far back. */
export function createDeep(view: View, { grid, frames }: Pick<Tectonics, "grid" | "frames">) {
  const n = grid.count, height = [0, 1].map(() => new Int16BufferAttribute(new Int16Array(n), 1)), seam = new BufferAttribute(new Uint8Array(n), 1, true);
  const geometry = new BufferGeometry().setAttribute("position", new BufferAttribute(Float32Array.from(grid.pos), 3)).setAttribute("before", height[0]!).setAttribute("after", height[1]!).setAttribute("seam", seam);
  geometry.setIndex(new Uint32BufferAttribute(Uint32Array.from(grid.tris), 1));
  const own = { uBlend: { value: 0 }, uShown: { value: 0 } }, first = frames[0]!.year, last = frames[frames.length - 1]!.year;
  const globe = new Mesh(geometry, new ShaderMaterial({ glslVersion: GLSL3, vertexShader: DEEP_VERT, fragmentShader: DEEP_FRAG, depthFunc: AlwaysDepth, uniforms: { ...view.uniforms, ...own } }));
  globe.frustumCulled = false;
  globe.renderOrder = 1;
  globe.visible = false;
  let wanted = 0, shown = -1, then: number | undefined;

  /** Averages each cell with its neighbours, so that coasts and seams run smoothly across the coarse grid. */
  const soften = (from: ArrayLike<number>, to: { [c: number]: number }) => {
    for (let c = 0; c < n; c++) {
      let sum = from[c]! * 2;
      for (let i = 0; i < grid.degree[c]!; i++) sum += from[grid.nbr[c * 6 + i]!]!;
      to[c] = sum / (grid.degree[c]! + 2);
    }
  };
  const load = (k: number) => {
    const { plate, elevation } = frames[k]!;
    soften(elevation, height[0]!.array);
    soften(frames[Math.min(k + 1, frames.length - 1)]!.elevation, height[1]!.array);
    soften(plate.map((p, c) => (neighbours(grid, c).some((o) => plate[o] !== p) ? 255 : 0)), seam.array);
    for (const a of [...height, seam]) a.needsUpdate = true;
    shown = k;
  };
  const remove = view.addLayer({
    object: globe,
    update({ seconds, altitude }) {
      // The grid is too coarse to see up close, so the old globe waits until the camera has climbed.
      const dt = seconds - (then ?? seconds), step = dt / FADE_SECONDS, now = own.uShown.value, goal = altitude > LOWEST ? wanted : 0;
      then = seconds;
      own.uShown.value = now < goal ? Math.min(goal, now + step) : Math.max(goal, now - step);
      globe.visible = own.uShown.value > 0;
    },
    dispose() { geometry.dispose(); globe.material.dispose(); },
  });
  return {
    first, last,
    setYear(year: number) {
      wanted = year < last / 2 ? 1 : 0;
      if (!wanted) return;
      const at = Math.max(0, Math.min(frames.length - 1.001, ((year - first) / (last - first)) * (frames.length - 1))), k = Math.floor(at);
      if (k !== shown) load(k);
      own.uBlend.value = at - k;
    },
    remove,
  };
}
