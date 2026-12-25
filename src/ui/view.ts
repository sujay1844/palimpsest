export type Vec3 = [number, number, number];

/** What the interface needs from the renderer. */
export interface View {
  readonly altitude: number;
  flyTo(p: Vec3, altitude: number, heading?: number, pitch?: number): Promise<void>;
  pick(x: number, y: number): Vec3 | null;
  project(p: Vec3, height: number): { x: number; y: number; visible: boolean };
  heightAt(p: Vec3): number;
  onFrame(callback: (dt: number) => void): () => void;
  setOverlay(colours: Uint8Array | null, opacity?: number): void;
}
