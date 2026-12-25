export type Vec3 = [number, number, number];

/** What the interface needs from the renderer. */
export interface View {
  readonly altitude: number;
  flyTo(p: Vec3, altitude: number, heading?: number, pitch?: number): Promise<void>;
  /** Flies until a place fills the middle of the screen, `distance` metres away. */
  approach(p: Vec3, distance: number, heading?: number, pitch?: number): Promise<void>;
  /** Holds the camera there at once. */
  hover(p: Vec3, distance: number, heading: number, pitch: number): void;
  setLocalTime(hour: number): void;
  setSeason(share: number): void;
  readonly localTime: number;
  pick(x: number, y: number): Vec3 | null;
  project(p: Vec3, height: number): { x: number; y: number; visible: boolean };
  heightAt(p: Vec3): number;
  onFrame(callback: (dt: number) => void): () => void;
  setOverlay(colours: Uint8Array | null, opacity?: number): void;
}
