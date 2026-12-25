import type { Jobs, Order, Setup } from "./ground.worker";
import GroundWorker from "./ground.worker?worker";

const DEPTH = 2;

/** A pool of workers that shape the ground. Callers should offer work only while `free` is positive, so priorities stay fresh. */
export class Crew {
  private readonly hands: { worker: Worker; busy: number }[];
  private readonly waiting = new Map<number, { resolve: (result: never) => void; hand: { busy: number } }>();
  private next = 0;

  constructor(setup: Setup, size = Math.max(2, Math.min(8, navigator.hardwareConcurrency - 3))) {
    this.hands = Array.from({ length: size }, () => {
      const hand = { worker: new GroundWorker(), busy: 0 };
      hand.worker.onmessage = ({ data }: MessageEvent<{ id: number; result: never }>) => {
        const job = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        hand.busy--;
        job?.resolve(data.result);
      };
      hand.worker.onerror = (e) => { throw new Error(`Ground worker failed: ${e.message}`); };
      hand.worker.postMessage(setup);
      return hand;
    });
  }

  get free(): number { return this.hands.reduce((n, h) => n + DEPTH - h.busy, 0); }

  run<K extends keyof Jobs>(job: K, order: Jobs[K]["order"]): Promise<Jobs[K]["result"]> {
    const hand = this.hands.reduce((a, b) => (b.busy < a.busy ? b : a)), id = this.next++;
    hand.busy++;
    hand.worker.postMessage({ id, job, order } as Order);
    return new Promise((resolve) => this.waiting.set(id, { resolve, hand }));
  }

  dispose(): void { this.hands.forEach((h) => h.worker.terminate()); }
}
