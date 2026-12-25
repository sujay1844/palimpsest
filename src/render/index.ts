import {
  CubeTexture, Data3DTexture, DataTexture, Frustum, LinearFilter, LinearMipmapLinearFilter, Matrix4, NearestFilter, RepeatWrapping, RGBAFormat, Scene,
  UnsignedByteType, Vector2, Vector3, WebGLRenderer, type Object3D, type PerspectiveCamera, type Texture,
} from "three";
import type { Settlement } from "../sim/people";
import type { Planet } from "../sim/planet";
import { Crew } from "../worker/crew";
import { paintAir, Painter, pass, target, type Uniforms } from "./atmosphere";
import { naturalPitch, Rig, type Pose } from "./camera";
import { Weather } from "./clouds";
import { landward } from "./genesis";
import { MAP, VOLUME, type FaceMaps } from "./maps";
import { buildRelief, RADIUS, Relief, type ReliefData } from "./relief";
import { Overlay } from "./overlay";
import { Shadows } from "./shadows";
import { createStars, Darkroom } from "./sky";
import { OVERCAST_FRAG } from "./shaders/plants";
import { Terrain } from "./terrain";
import { Vegetation } from "./vegetation";
import { along, compass, dot, length, times, turn, unit, type Vec } from "./vec";
import { Census, NO_WORKS, type Works } from "./works";

export { buildRelief, createHeightAt, RADIUS, Relief, type ReliefData } from "./relief";
export { compass, place, type Vec } from "./vec";
export type { Pose } from "./camera";

export interface CameraInfo {
  /** Planet-space position in metres, the unit vector below it, and heights above the sea and above the ground. */
  position: Vec;
  up: Vec;
  altitude: number;
  aboveGround: number;
  heading: number;
  pitch: number;
  /** Direction to the sun, and how much daylight reaches the camera's surroundings, 0 to 1. */
  sun: Vec;
  daylight: number;
  camera: PerspectiveCamera;
  seconds: number;
}

/** Something else that lives on the planet. Its `object` is added to the scene, whose origin is always the camera. */
export interface Layer { object?: Object3D; update?(info: CameraInfo): void; dispose?(): void }

const SUN_POWER = 20, TILT = (18 * Math.PI) / 180, WRAP = 8192, MAX_PIXEL_RATIO = 1.5;
const smooth = (lo: number, hi: number, v: number) => { const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

export type View = Awaited<ReturnType<typeof createView>>;

/** Opens a window on a planet. Resolves once there is something to see. */
export async function createView(canvas: HTMLCanvasElement, planet: Planet, reliefData: ReliefData = buildRelief(planet), works: Works = NO_WORKS(planet.grid)) {
  const renderer = new WebGLRenderer({ canvas, antialias: false, reversedDepthBuffer: true, powerPreference: "high-performance", stencil: false, depth: false });
  renderer.autoClear = true;
  renderer.setClearColor(0, 0);
  renderer.info.autoReset = false;
  const crew = new Crew({ grid: planet.grid, relief: reliefData, climate: planet.climate, works }), relief = new Relief(planet.grid, reliefData);
  const painter = new Painter(renderer), air = paintAir(painter);
  const [faces, volume] = await Promise.all([Promise.all([0, 1, 2, 3, 4, 5].map((f) => crew.run("face", f))), crew.run("volume", planet.seed)]);
  const maps = { ground: cubeOf(faces, "ground", renderer), climate: cubeOf(faces, "climate", renderer), cells: cubeOf(faces, "cells", renderer, true) }, noise = noiseOf(volume);

  const shadows = new Shadows(renderer), overlay = new Overlay(planet.grid), census = new Census(works.site);
  const shared = {
    ...air.uniforms, ...shadows.uniforms, ...overlay.uniforms, ...census.uniforms, uYear: { value: 0 }, uCellMap: { value: maps.cells }, uGroundMap: { value: maps.ground }, uClimateMap: { value: maps.climate }, uNoise: { value: noise },
    uCamera: { value: new Vector3() }, uCameraWrap: { value: new Vector3() }, uUp: { value: new Vector3() }, uHeight: { value: 0 },
    uSun: { value: new Vector3(0, 0, 1) }, uMoon: { value: new Vector3() }, uSunPower: { value: SUN_POWER }, uMoonlight: { value: 0 },
    uSeconds: { value: 0 }, uSeason: { value: 0 }, uCloudTime: { value: 0 }, uCloudiness: { value: 0.5 },
    uOvercast: { value: null as Texture | null }, uCloudMap: { value: null as Texture | null },
  } satisfies Uniforms;

  // Cloud shadows on the plants, worked out once a frame rather than for every leaf.
  const overcast = target(new Vector2(128, 128)), shade = pass(OVERCAST_FRAG, shared), weather = new Weather(painter, shared);
  shared.uOvercast.value = overcast.texture;
  shared.uCloudMap.value = weather.map.texture;
  const scene = new Scene(), terrain = new Terrain(renderer, crew, shared), darkroom = new Darkroom(painter, shared), stars = createStars(planet.seed, renderer), plants = new Vegetation(crew, shared);
  scene.matrixWorldAutoUpdate = true;
  scene.add(stars, terrain.mesh, plants.group);
  await terrain.begin();

  const rig = new Rig(canvas, relief, (x, y) => pick(x, y)), { camera } = rig, frustum = new Frustum(), projection = new Matrix4();
  const frames = new Set<(dt: number) => void>(), layers = new Set<Layer>(), anchors = new Map<Object3D, { spot: Vec }>();
  let wrapped: Vec = [0, 0, 0], hours = 12, season = 0, seconds = 0, sharpness = 1, pace = 16, wait = 0, patience = 600, last = 0, raf = 0, width = 0, height = 0, pixelsPerRadian = 1, info: CameraInfo;

  function resize(): void {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio) * sharpness;
    if (w === width && h === height && ratio === renderer.getPixelRatio()) return;
    width = w; height = h;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    darkroom.resize(Math.round(w * ratio), Math.round(h * ratio));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    stars.material.uniforms.uPixelRatio!.value = ratio;
    pixelsPerRadian = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  /** The planet stands still and the sky turns: noon is over longitude 0 at 12:00, and the sun moves west. */
  function heavens(): { sun: Vec; moon: Vec } {
    const lon = ((12 - hours) / 24) * 2 * Math.PI, declination = TILT * Math.sin(season * 2 * Math.PI), c = Math.cos(declination);
    const sun: Vec = [c * Math.sin(lon), Math.sin(declination), c * Math.cos(lon)];
    return { sun, moon: unit(turn(times(sun, -1), unit([0.12, 1, 0.05]), -0.75)) };
  }

  function light(): void {
    const { position, pose } = rig, { sun, moon } = heavens(), mu = dot(pose.at, sun), v = shared;
    wrapped = position.map((p) => p - Math.floor(p / WRAP) * WRAP) as Vec;
    v.uCamera.value.set(...position); v.uCameraWrap.value.set(...wrapped); v.uUp.value.set(...pose.at); v.uHeight.value = pose.altitude / 1000;
    v.uSun.value.set(...sun); v.uMoon.value.set(...moon); v.uSeconds.value = seconds; v.uCloudTime.value = seconds / 240;
    v.uSeason.value = Math.sin(season * 2 * Math.PI); v.uMoonlight.value = SUN_POWER * 0.0011;
    stars.rotation.y = -(hours / 24) * 2 * Math.PI;
    // Daylight drowns the stars for anyone inside the air.
    stars.material.uniforms.uFaint!.value = 1 - (1 - smooth(15_000, 70_000, pose.altitude)) * smooth(-0.2, -0.05, mu);
    info = {
      position, up: pose.at, altitude: pose.altitude, aboveGround: rig.aboveGround, heading: pose.heading, pitch: pose.pitch, sun,
      daylight: smooth(-0.12, 0.2, mu), camera, seconds,
    };
  }

  /** Eyes adapt: open wide at night near the ground, and settle on the lit side from space. */
  function exposure(): number {
    const mu = dot(info.up, info.sun), far = smooth(60_000, 900_000, info.altitude), ground = 0.46 + 9 * (1 - smooth(-0.14, 0.02, mu)) + 0.55 * (1 - smooth(-0.05, 0.28, mu));
    const space = 0.4 + 0.5 * (1 - smooth(-0.6, 0.3, mu));
    return Math.exp(Math.log(ground) * (1 - far) + Math.log(space) * far);
  }

  function render(dt: number, hurry = false): void {
    resize();
    renderer.info.reset();
    seconds += dt;
    rig.update(dt);
    light();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const [x, y, z] = info.position;
    terrain.update({ x, y, z, altitude: info.altitude }, frustum, pixelsPerRadian, performance.now(), hurry);
    overlay.update(info.altitude, pixelsPerRadian);
    plants.update({ x, y, z, altitude: info.altitude }, info.aboveGround);
    for (const [object, { spot }] of anchors) object.position.set(spot[0] - x, spot[1] - y, spot[2] - z);
    layers.forEach((l) => l.update?.(info));
    frames.forEach((f) => f(dt));
    weather.update(shared.uCloudTime.value);
    if (info.aboveGround < 8000) painter.paint(shade, overcast);
    shadows.update(scene, [terrain.mesh, stars], plants, info, wrapped);
    renderer.setRenderTarget(darkroom.scene);
    renderer.render(scene, camera);
    darkroom.develop(camera, exposure(), 1 - smooth(500, 3000, info.aboveGround));
  }

  /** Trades sharpness for smoothness when frames run late, and tries to win it back later, less eagerly after each failure. */
  function keepPace(ms: number): void {
    if (ms > 100 || document.hidden) return;
    pace += (ms - pace) * 0.05;
    if (++wait < 45) return;
    if (pace > 20 && sharpness > 0.55) { sharpness *= 0.85; wait = 0; pace = 16; patience = Math.min(7200, patience * 2); }
    else if (pace < 17.5 && sharpness < 1 && wait > patience) { sharpness = Math.min(1, sharpness / 0.85); wait = 0; }
  }

  function loop(now: number): void {
    raf = requestAnimationFrame(loop);
    if (last > 0) keepPace(now - last);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    render(dt);
  }

  /** Point on the drawn surface under a spot on the canvas, or null for the sky. */
  function pick(px: number, py: number): Vec | null {
    const o = rig.position, d = rig.ray(px, py), sphere = RADIUS + 7000, b = dot(o, d), c = dot(o, o) - sphere * sphere, q = b * b - c;
    if (q < 0 || (c > 0 && b > 0)) return null;
    let t = c > 0 ? -b - Math.sqrt(q) : 0, before = t;
    const above = (s: number) => { const p = along(o, d, s), l = length(p); return l - RADIUS - relief.surfaceAt(p[0] / l, p[1] / l, p[2] / l); };
    for (let k = 0, gap = above(t); k < 400; k++) {
      if (gap <= 0) {
        for (let n = 0; n < 24; n++) { const m = (before + t) / 2; if (above(m) > 0) before = m; else t = m; }
        return unit(along(o, d, t));
      }
      before = t;
      t += Math.max(0.3, gap * 0.45, t * 0.0006);
      if (t > -b + Math.sqrt(q)) return null;
      gap = above(t);
    }
    return null;
  }

  /** Where a point `height` metres above sea level appears on the canvas; not visible when behind the camera, the horizon or off screen. */
  function project(p: ArrayLike<number>, metres: number): { x: number; y: number; visible: boolean } {
    const eye = rig.position, r = RADIUS + metres, rel = along(times(p, r), eye, -1), far = length(rel), v = new Vector3(...rel).applyMatrix4(camera.matrixWorldInverse);
    const ahead = v.z < 0, tall = Math.tan((camera.fov * Math.PI) / 360) * Math.max(1e-6, -v.z), x = (v.x / (tall * camera.aspect) + 1) * 0.5 * width, y = (1 - v.y / tall) * 0.5 * height;
    const a = info.altitude, horizon = Math.sqrt(Math.max(0, a * (2 * RADIUS + a))) + Math.sqrt(Math.max(0, metres * (2 * RADIUS + metres)));
    return { x, y, visible: ahead && far < horizon + 50 && x >= 0 && y >= 0 && x <= width && y <= height };
  }

  /** Pins an object to the planet: its x axis points east, y up and z south, and it stays put to the millimetre as the camera moves. */
  function anchor<T extends Object3D>(object: T, p: ArrayLike<number>, metres = relief.heightAt(p[0]!, p[1]!, p[2]!)): T {
    const { east, north } = compass(p);
    object.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...east), new Vector3(p[0]!, p[1]!, p[2]!), new Vector3(...times(north, -1))));
    anchors.set(object, { spot: times(p, RADIUS + metres) });
    if (!object.parent) scene.add(object);
    return object;
  }

  function release(object: Object3D): void { anchors.delete(object); object.removeFromParent(); }

  /** Runs frames without waiting for the screen until nothing is left to load. */
  async function settle(limitMs = 20_000): Promise<boolean> {
    const until = performance.now() + limitMs;
    do {
      render(0, true);
      await new Promise((r) => setTimeout(r, 4));
    } while (!(terrain.idle && plants.idle) && performance.now() < until);
    shadows.spoil();
    render(0, true);
    render(0, true);
    return terrain.idle && plants.idle;
  }

  const view = {
    scene, camera, renderer, crew, uniforms: shared,
    setTime(h: number) { hours = ((h % 24) + 24) % 24; },
    /** Sets the clock so that it is this hour at a place. */
    setLocalTime(h: number, p: ArrayLike<number> = rig.pose.at) { view.setTime(h - (Math.atan2(p[0]!, p[2]!) / (2 * Math.PI)) * 24); },
    get time() { return hours; },
    get localTime() { const [x, , z] = rig.pose.at; return (((hours + (Math.atan2(x, z) / (2 * Math.PI)) * 24) % 24) + 24) % 24; },
    /** A share of the year: 0 is the northern spring equinox and 0.25 midsummer. */
    setSeason(s: number) { season = s - Math.floor(s); },
    flyTo: (p: ArrayLike<number>, altitude: number, heading?: number, pitch?: number) => rig.flyTo(p, altitude, heading, pitch),
    jump: (pose: Partial<Pose>) => rig.jump(pose),
    /** Pose from which a place sits in the middle of the screen, `distance` metres away. */
    vantage(p: ArrayLike<number>, distance: number, heading: number, pitch: number): Pose {
      const { east, north } = compass(p), back = Math.cos(pitch) * distance, spot = times(p, RADIUS + relief.surfaceAt(p[0]!, p[1]!, p[2]!));
      const eye = along(along(spot, along(times(north, Math.cos(heading)), east, Math.sin(heading)), -back), p, -Math.sin(pitch) * distance), l = length(eye);
      return { at: times(eye, 1 / l), altitude: l - RADIUS, heading, pitch };
    },
    approach(p: ArrayLike<number>, distance: number, heading = 0, pitch = naturalPitch(distance)) {
      const { at, altitude } = view.vantage(p, distance, heading, pitch);
      return rig.flyTo(at, altitude - relief.surfaceAt(...at), heading, pitch);
    },
    hover(p: ArrayLike<number>, distance: number, heading: number, pitch: number) { rig.jump(view.vantage(p, distance, heading, pitch)); },
    walk(on: boolean) { rig.setWalking(on); },
    /** Lays one RGBA colour per grid cell over the land, fading out near the ground; null takes it away. */
    setOverlay(colours: Uint8Array | null, opacity = 0.7) { overlay.set(colours, opacity); },
    /** Fells the trees within `metres` of a place, and pulls up the grass within `bare`, for a town to stand there. Returns a way to let them grow back. */
    clear: (p: ArrayLike<number>, metres: number, bare = 0) => plants.clear(times(p, RADIUS + relief.heightAt(p[0]!, p[1]!, p[2]!)), metres, bare),
    /** Paints streets, fields, roads and lamplight as they were in a given year. */
    setYear(towns: readonly Settlement[], year: number) { census.take(towns, year); },
    pick, project, anchor, release,
    heightAt: (p: ArrayLike<number>) => relief.heightAt(p[0]!, p[1]!, p[2]!),
    surfaceAt: (p: ArrayLike<number>) => relief.surfaceAt(p[0]!, p[1]!, p[2]!),
    /** Light at a place, to match things of your own to the land: multiply reflectance by `sunColour` times the cosine of the sun's angle, plus `skyColour`.
     *  `sun` points along x east, y up and z south, as inside an anchored object. `night` runs from 0 by day to 1 in the dark. */
    lightAt(p: ArrayLike<number>, metres = relief.heightAt(p[0]!, p[1]!, p[2]!)) {
      const { sun: s, moon } = heavens(), up: Vec = [p[0]!, p[1]!, p[2]!], { east, north } = compass(p), mu = dot(up, s), { sun, shade } = air.lightAt(metres / 1000, mu), scale = SUN_POWER / Math.PI;
      const dim = 0.0006 + 0.0011 * Math.max(0, dot(up, moon)), tint = [0.45, 0.6, 1];
      return { sun: [dot(east, s), mu, -dot(north, s)] as Vec, sunColour: times(sun, scale), skyColour: shade.map((v, k) => (v + dim * tint[k]!) * scale) as Vec, night: 1 - smooth(-0.1, 0.06, mu) };
    },
    waterAt: (p: ArrayLike<number>) => relief.isWater(p[0]!, p[1]!, p[2]!),
    get altitude() { return rig.pose.altitude; },
    get info() { return info; },
    onFrame(callback: (dt: number) => void) { frames.add(callback); return () => { frames.delete(callback); }; },
    addLayer(layer: Layer) {
      layers.add(layer);
      if (layer.object && !layer.object.parent) scene.add(layer.object);
      return () => { layers.delete(layer); if (layer.object) release(layer.object); layer.dispose?.(); };
    },
    dispose() {
      cancelAnimationFrame(raf);
      layers.forEach((l) => l.dispose?.());
      [rig, terrain, plants, shadows, overlay, census, overcast, shade, weather, darkroom, air, painter, crew, maps.ground, maps.climate, maps.cells, noise, stars.geometry, stars.material, renderer].forEach((d) => d.dispose());
    },
  };

  resize();
  rig.jump({ at: landward(planet.grid.pos, planet.terrain.elevation) });
  view.setLocalTime(9.5);
  render(0);
  raf = requestAnimationFrame(loop);

  const debug = {
    view, rig, terrain, relief, planetGrid: planet.grid, renderer, uniforms: shared, settle,
    /** Stops the clock, so frames only happen when asked for. */
    pause() { cancelAnimationFrame(raf); },
    resume() { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(loop); },
    frame: (dt = 0) => render(dt),
    setSeconds(s: number) { seconds = s; },
    stats: () => ({ sharpness, patches: terrain.drawn, missing: terrain.missing, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, plants: plants.group.children.filter((c) => c.visible).length }),
  };
  Object.assign(window, { __view: debug });
  return view;
}

function cubeOf(faces: FaceMaps[], kind: keyof FaceMaps, renderer: WebGLRenderer, exact = false): CubeTexture {
  const cube = new CubeTexture(faces.map((f) => Object.assign(new DataTexture(f[kind], MAP, MAP, RGBAFormat, UnsignedByteType), { needsUpdate: true })) as never);
  Object.assign(cube, { format: RGBAFormat, type: UnsignedByteType, minFilter: exact ? NearestFilter : LinearMipmapLinearFilter, magFilter: exact ? NearestFilter : LinearFilter, generateMipmaps: !exact, needsUpdate: true });
  renderer.initTexture(cube);
  return cube;
}

function noiseOf(data: Uint8Array<ArrayBuffer>): Data3DTexture {
  const noise = new Data3DTexture(data, VOLUME, VOLUME, VOLUME);
  Object.assign(noise, { format: RGBAFormat, type: UnsignedByteType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, wrapR: RepeatWrapping, generateMipmaps: true, needsUpdate: true });
  return noise;
}
