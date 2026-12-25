import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { RADIUS } from "./relief";
import { along, angle, compass, cross, dot, length, times, turn, unit, type Vec } from "./vec";

/** `at` is the unit vector below the camera, `altitude` is metres above sea level, `heading` runs clockwise from north and `pitch` up from the horizon, in radians. */
export interface Pose { at: Vec; altitude: number; heading: number; pitch: number }
export interface Terrainlike { surfaceAt(x: number, y: number, z: number): number }

const EYE_HEIGHT = 1.7, CLEARANCE = 2.5, CEILING = 6e6, SPIN_ABOVE = 40_000, WALK = 1.8, RUN = 9;
const TILT_LIMIT = Math.PI / 2 - 0.001;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** How far the view tips down by default: straight down from orbit, toward the horizon near the ground. */
export const naturalPitch = (altitude: number) => {
  const t = clamp(Math.log(altitude / 1500) / Math.log(900_000 / 1500), 0, 1);
  return -(0.25 + (Math.PI / 2 - 0.25) * t * t * (3 - 2 * t));
};

interface Flight { from: Pose; to: Pose; axis: Vec; arc: number; floor: [number, number]; progress: Float64Array; height: Float64Array; bump: number; seconds: number; t: number; done: () => void }

/** One camera from orbit to eye height: it spins the globe from afar, flies freely when low, and can walk. */
export class Rig {
  readonly camera = new PerspectiveCamera(50, 1, 0.2, 2e7);
  pose: Pose = { at: [0, 0, 1], altitude: 2.6e6, heading: 0, pitch: -Math.PI / 2 };
  walking = false;
  private flight: Flight | null = null;
  private readonly keys = new Set<string>();
  private drag: { x: number; y: number; look: boolean; grabbed: Vec | null } | null = null;
  private zoom = 0;
  private zoomAt: [number, number] = [0, 0];
  private spin: { axis: Vec; rate: number } | null = null;
  private velocity: Vec = [0, 0, 0];
  private readonly undo: (() => void)[] = [];
  private readonly basis = new Matrix4();

  constructor(private readonly canvas: HTMLElement, private readonly ground: Terrainlike, private readonly pick: (x: number, y: number) => Vec | null) {
    canvas.style.touchAction = "none";
    this.on(canvas, "pointerdown", (e) => this.press(e));
    this.on(canvas, "pointermove", (e) => this.move(e));
    this.on(canvas, "pointerup", () => { this.drag = null; });
    this.on(canvas, "pointercancel", () => { this.drag = null; });
    this.on(canvas, "contextmenu", (e) => e.preventDefault());
    this.on(canvas, "wheel", (e) => {
      e.preventDefault();
      this.interrupt();
      this.zoom = clamp(this.zoom - e.deltaY * (e.deltaMode ? 0.03 : 0.0016) * (e.ctrlKey ? 4 : 1), -3, 3);
      this.zoomAt = [e.offsetX, e.offsetY];
    }, { passive: false });
    this.on(window, "keydown", (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey) return;
      if (e.code === "KeyG" && !e.repeat) this.setWalking(!this.walking);
      this.keys.add(e.code);
    });
    this.on(window, "keyup", (e) => this.keys.delete(e.code));
    this.on(window, "blur", () => this.keys.clear());
  }

  private on<K extends keyof HTMLElementEventMap>(target: EventTarget, type: K, act: (e: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions): void {
    target.addEventListener(type, act as EventListener, options);
    this.undo.push(() => target.removeEventListener(type, act as EventListener, options));
  }

  dispose(): void { this.interrupt(); this.undo.forEach((f) => f()); }

  get position(): Vec { return times(this.pose.at, RADIUS + this.pose.altitude); }
  get aboveGround(): number { return this.pose.altitude - this.ground.surfaceAt(...this.pose.at); }

  /** Direction the camera looks in, and which way is up on screen. */
  axes(pose = this.pose): { forward: Vec; right: Vec; top: Vec } {
    const { east, north } = compass(pose.at), level = along(times(north, Math.cos(pose.heading)), east, Math.sin(pose.heading));
    const forward = along(times(level, Math.cos(pose.pitch)), pose.at, Math.sin(pose.pitch)), right = cross(level, pose.at);
    return { forward, right, top: cross(right, forward) };
  }

  /** Ray through a point on the canvas, in CSS pixels. */
  ray(x: number, y: number): Vec {
    const { forward, right, top } = this.axes(), tall = Math.tan((this.camera.fov * Math.PI) / 360), w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    return unit(along(along(forward, right, ((2 * x) / w - 1) * tall * (w / h)), top, (1 - (2 * y) / h) * tall));
  }

  jump(pose: Partial<Pose>): void {
    this.interrupt();
    this.halt();
    this.walking = false;
    this.pose = { ...this.pose, ...pose };
    this.pose.at = unit(this.pose.at);
    this.land();
    this.aim();
  }

  setWalking(on: boolean): void {
    if (on === this.walking) return;
    this.interrupt();
    this.halt();
    this.walking = on;
    if (on && this.pose.pitch < -0.5) this.pose.pitch = -0.05;
    if (!on) this.pose.altitude += 3;
  }

  /** Altitude here is height above the ground, so the same call works on a plain or a plateau. */
  flyTo(target: ArrayLike<number>, altitude: number, heading = this.pose.heading, pitch = naturalPitch(altitude)): Promise<void> {
    this.interrupt();
    this.halt();
    this.walking = false;
    const from = { ...this.pose }, at = unit(target), arc = angle(from.at, at), side = cross(from.at, at);
    const axis = length(side) > 1e-9 ? unit(side) : compass(from.at).east;
    const under = this.ground.surfaceAt(...from.at), a0 = Math.max(CLEARANCE, from.altitude - under), a1 = Math.max(CLEARANCE, altitude);
    const peak = Math.min(2.4e6, arc * RADIUS * 0.55), bump = Math.max(0, Math.log(Math.max(peak, 1)) - (Math.log(a0) + Math.log(a1)) / 2), N = 128;
    const height = new Float64Array(N + 1), progress = new Float64Array(N + 1);
    for (let k = 0; k <= N; k++) {
      const s = k / N;
      height[k] = Math.exp(Math.log(a0) * (1 - s) + Math.log(a1) * s + bump * Math.sin(Math.PI * s) ** 1.5);
    }
    // Cover ground at a rate that matches height, so the land never streaks past.
    for (let k = 1; k <= N; k++) progress[k] = progress[k - 1]! + height[k]! + height[k - 1]!;
    for (let k = 1; k <= N; k++) progress[k]! /= progress[N]!;
    const climb = Math.abs(Math.log(a1 / a0)) + 2 * bump, seconds = clamp(1.6 + 0.62 * climb + 1.2 * arc, 1.5, 14);
    return new Promise((done) => {
      this.flight = { from, to: { at, altitude: a1, heading, pitch }, axis, arc, floor: [under, this.ground.surfaceAt(...at)], progress, height, bump, seconds, t: 0, done };
    });
  }

  get flying(): boolean { return this.flight !== null; }

  private interrupt(): void {
    const flight = this.flight;
    this.flight = null;
    flight?.done();
  }

  private halt(): void { this.zoom = 0; this.velocity = [0, 0, 0]; this.spin = null; }

  private press(e: PointerEvent): void {
    this.interrupt();
    if (e.isTrusted) this.canvas.setPointerCapture(e.pointerId);
    this.spin = null;
    const look = this.walking || e.button !== 0 || e.shiftKey || e.ctrlKey || this.aboveGround < SPIN_ABOVE;
    this.drag = { x: e.offsetX, y: e.offsetY, look, grabbed: look ? null : this.grab(e.offsetX, e.offsetY) };
  }

  /** Where a ray meets the sea-level sphere, which is steadier to hold than the terrain. */
  private grab(x: number, y: number): Vec | null {
    const o = this.position, d = this.ray(x, y), b = dot(o, d), c = dot(o, o) - RADIUS * RADIUS, q = b * b - c;
    return q > 0 && b < 0 ? unit(along(o, d, -b - Math.sqrt(q))) : null;
  }

  private move(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
    drag.x = e.offsetX; drag.y = e.offsetY;
    if (drag.look) {
      const rate = ((this.camera.fov * Math.PI) / 180 / (this.canvas.clientHeight || 1)) * 1.1;
      this.pose.heading = wrap(this.pose.heading - dx * rate);
      this.pose.pitch = clamp(this.pose.pitch + dy * rate, -TILT_LIMIT, TILT_LIMIT);
      return;
    }
    const now = this.grab(e.offsetX, e.offsetY);
    if (!now || !drag.grabbed) return;
    const by = angle(now, drag.grabbed);
    if (by < 1e-9) return;
    const axis = unit(cross(now, drag.grabbed));
    this.carry(axis, by);
    this.spin = { axis, rate: by * 60 };
    drag.grabbed = this.grab(e.offsetX, e.offsetY);
  }

  /** Moves over the sphere, keeping north steady except where the pole makes that impossible. */
  private carry(axis: Vec, by: number): void {
    const at = unit(turn(this.pose.at, axis, by));
    if (Math.abs(at[1]) < 0.985) { this.pose.at = at; return; }
    const { forward, top } = this.axes(), ahead = this.pose.pitch < -1.2 ? top : forward, moved = turn(ahead, axis, by), { east, north } = compass(at);
    this.pose.at = at;
    this.pose.heading = Math.atan2(dot(moved, east), dot(moved, north));
  }

  update(dt: number): void {
    if (this.flight) this.advance(this.flight, dt);
    else {
      this.steer(dt);
      this.applyZoom(dt);
      if (this.spin && !this.drag) {
        this.carry(this.spin.axis, this.spin.rate * dt);
        this.spin.rate *= Math.exp(-dt * 3.2);
        if (this.spin.rate < 1e-6) this.spin = null;
      }
    }
    this.land();
    this.aim();
  }

  private advance(f: Flight, dt: number): void {
    f.t = Math.min(1, f.t + dt / f.seconds);
    const s = ease(f.t), k = s * (f.height.length - 1), i = Math.min(f.height.length - 2, Math.floor(k)), w = k - i, mix = (a: Float64Array) => a[i]! * (1 - w) + a[i + 1]! * w;
    const arch = Math.sin(Math.PI * s) * Math.min(1, f.bump / 3), glide = f.from.pitch + (f.to.pitch - f.from.pitch) * s, height = mix(f.height);
    this.pose = {
      at: unit(turn(f.from.at, f.axis, f.arc * mix(f.progress))),
      altitude: f.floor[0] * (1 - s) + f.floor[1] * s + height,
      heading: wrap(f.from.heading + wrap(f.to.heading - f.from.heading) * s),
      pitch: glide + (Math.min(glide, naturalPitch(height)) - glide) * arch,
    };
    if (f.t >= 1) { this.pose.at = f.to.at; this.interrupt(); }
  }

  private steer(dt: number): void {
    const held = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0), { forward, right } = this.axes(), up = this.pose.at;
    const ahead = held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown"), across = held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft"), lift = held("KeyE", "Space") - held("KeyQ", "KeyC");
    const fast = held("ShiftLeft", "ShiftRight"), level = cross(up, right), going = this.walking || this.pose.pitch < -1.1 ? level : forward;
    const pace = this.walking ? (fast ? RUN : WALK) : Math.min(Math.max(3, this.aboveGround), 1.5e6) * (fast ? 2.4 : 0.7);
    const wish = along(along(times(going, ahead), right, across), up, this.walking ? 0 : lift), l = length(wish);
    const aim: Vec = l > 0 ? times(wish, pace / l) : [0, 0, 0];
    this.velocity = along(this.velocity, along(aim, this.velocity, -1), 1 - Math.exp(-dt * (this.walking ? 9 : 4)));
    if (length(this.velocity) < 1e-3) return;
    this.step(times(this.velocity, dt));
  }

  /** Moves through space by a vector, carrying the heading along so the view does not twist. */
  private step(by: Vec): void {
    const { forward, top } = this.axes(), ahead = this.pose.pitch < -1.2 ? top : forward;
    const to = along(this.position, by, 1), l = length(to), at = times(to, 1 / l), { east, north } = compass(at);
    this.pose = { ...this.pose, at, altitude: l - RADIUS, heading: Math.abs(at[1]) < 0.9995 ? Math.atan2(dot(ahead, east), dot(ahead, north)) : this.pose.heading };
  }

  private applyZoom(dt: number): void {
    if (Math.abs(this.zoom) < 1e-4 || this.walking) return;
    const part = this.zoom * (1 - Math.exp(-dt * 7)), { altitude, heading } = this.pose, above = this.aboveGround, target = part > 0 ? this.pick(...this.zoomAt) : null;
    this.zoom -= part;
    if (target) {
      const way = along(times(target, RADIUS + this.ground.surfaceAt(...target)), this.position, -1), far = length(way);
      if (far > 12) this.step(times(way, (1 - Math.exp(-part)) * Math.min(1, (above * 3) / far + 0.25)));
    } else if (part < 0) this.pose.altitude = Math.min(CEILING, altitude + Math.max(4, above) * (Math.exp(-part) - 1));
    if (this.pose.pitch < -1.2) this.pose.heading = heading;
    this.pose.pitch = clamp(this.pose.pitch + naturalPitch(this.pose.altitude) - naturalPitch(altitude), -TILT_LIMIT, TILT_LIMIT);
  }

  private land(): void {
    const floor = this.ground.surfaceAt(...this.pose.at);
    this.pose.altitude = this.walking ? floor + EYE_HEIGHT : clamp(this.pose.altitude, floor + CLEARANCE, CEILING);
  }

  private aim(): void {
    const { forward, right, top } = this.axes();
    this.basis.makeBasis(new Vector3(...right), new Vector3(...top), new Vector3(...times(forward, -1)));
    this.camera.quaternion.setFromRotationMatrix(this.basis);
    this.camera.updateMatrixWorld();
  }
}
