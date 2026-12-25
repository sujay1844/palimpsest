import { Grid } from "../core/grid";
import type { DriftMessage } from "../worker/drift.worker";
import { unit, type Vec } from "./vec";

const SIZE = 440, FRAMES_PER_SECOND = 45;
const SEA = [[9, 20, 46], [16, 44, 84], [44, 98, 138]] as const, LAND = [[96, 116, 76], [146, 128, 88], [128, 104, 88], [232, 232, 236]] as const;

const blend = (stops: readonly (readonly [number, number, number])[], t: number): [number, number, number] => {
  const k = Math.max(0, Math.min(0.9999, t)) * (stops.length - 1), i = Math.floor(k), a = stops[i]!, b = stops[i + 1]!;
  return [a[0] + (b[0] - a[0]) * (k - i), a[1] + (b[1] - a[1]) * (k - i), a[2] + (b[2] - a[2]) * (k - i)];
};

/** Where to look from, a little north of the equator, to see the side of a planet with the most land. */
export function landward(pos: ArrayLike<number>, elevation: Float32Array | Int16Array): Vec {
  let x = 0, z = 1e-6;
  for (let c = 0; c < elevation.length; c++) if (elevation[c]! > 0) { x += pos[c * 3]!; z += pos[c * 3 + 2]!; }
  return unit([x * 0.94, Math.hypot(x, z) * 0.34, z * 0.94]);
}

/** The waiting screen: honest progress, and the continents drifting as soon as they have been worked out. */
export function showGenesis(root: HTMLElement) {
  root.innerHTML = `<canvas width="${SIZE}" height="${SIZE}"></canvas><p class="year"></p><p class="stage">Gathering dust</p><div class="bar"><i></i></div>`;
  const canvas = root.querySelector("canvas")!, stage = root.querySelector<HTMLElement>(".stage")!, bar = root.querySelector<HTMLElement>("i")!, year = root.querySelector<HTMLElement>(".year")!;
  const context = canvas.getContext("2d")!, image = context.createImageData(SIZE, SIZE);
  let playing = 0, played: Promise<void> = Promise.resolve();

  function drift({ pos, frames }: DriftMessage): void {
    const grid = new Grid(Math.round(Math.log2((pos.length / 3 - 2) / 10) / 2)), cells = new Int32Array(SIZE * SIZE).fill(-1), shade = new Float32Array(SIZE * SIZE), edge = new Uint8Array(SIZE * SIZE);
    const [east, , out] = landward(pos, frames[frames.length - 1]!.elevation), sin = east / Math.hypot(east, out), cos = out / Math.hypot(east, out);
    for (let j = 0, hint = -1; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
      const x = ((i + 0.5) / SIZE) * 2.04 - 1.02, y = 1.02 - ((j + 0.5) / SIZE) * 2.04, r = x * x + y * y;
      if (r > 1) continue;
      const z = Math.sqrt(1 - r), k = j * SIZE + i;
      const up = y * 0.94 + z * 0.34, near = z * 0.94 - y * 0.34;
      cells[k] = hint = grid.nearest(x * cos + near * sin, up, near * cos - x * sin, hint);
      shade[k] = Math.max(0.1, Math.min(1.35, 0.25 + 1.4 * (x * -0.5 + y * 0.45 + z * 0.74)));
      edge[k] = Math.min(255, ((1 - Math.sqrt(r)) * SIZE) / 2 * 255);
    }
    let began = Infinity, done = () => {};
    played = new Promise((r) => { done = r; });
    const paint = (now: number) => {
      began = Math.min(began, now);
      const n = Math.min(frames.length - 1, Math.floor(((now - began) / 1000) * FRAMES_PER_SECOND)), { elevation, year: when } = frames[n]!;
      for (let k = 0, o = 0; k < cells.length; k++, o += 4) {
        const c = cells[k]!;
        if (c < 0) continue;
        const h = elevation[c]!, [r, g, b] = h > 0 ? blend(LAND, h / 5000) : blend(SEA, 1 + h / 5200), s = shade[k]!;
        image.data[o] = r * s; image.data[o + 1] = g * s; image.data[o + 2] = b * s; image.data[o + 3] = edge[k]!;
      }
      context.putImageData(image, 0, 0);
      year.textContent = when < -1e6 ? `${Math.round(-when / 1e6)} million years ago` : "The ice retreats";
      if (n < frames.length - 1) playing = requestAnimationFrame(paint);
      else done();
    };
    playing = requestAnimationFrame(paint);
  }

  return {
    drift,
    progress(name: string, share: number): void { stage.textContent = name; bar.style.width = `${Math.round(share * 100)}%`; },
    /** Leaves once the drift, if it has begun, has reached the present; a hidden page does not wait for it. */
    async finish(): Promise<void> {
      if (!document.hidden) await Promise.race([played, new Promise((r) => setTimeout(r, 2500))]);
      root.classList.add("gone");
      await new Promise((r) => setTimeout(r, 900));
      cancelAnimationFrame(playing);
      root.remove();
    },
  };
}
