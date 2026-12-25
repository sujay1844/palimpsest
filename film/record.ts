import { mkdirSync } from "node:fs";
import { openStage } from "./browser";

/** bun film/record.ts <shot> [out folder] [frames a second] [pixel ratio] [first second] [last second] */
const [name = "title", out = "out/film", rate = "60", ratio = "2", from = "0", to = "1e9"] = process.argv.slice(2), fps = Number(rate);
const site = "http://localhost:5201/", SEEDS: Record<string, string> = { midwinter: "midwinter", tennica: "tennica", hollyking: "hollyking" };
mkdirSync(out, { recursive: true });
const stage = await openStage(`${site}?seed=${SEEDS[name] ?? "palimpsest"}`, Number(ratio));
try {
  const bars = await stage.run(`import("/film/stage.ts").then(async (m) => { window.__film = m; await m.begin("${name}"); return m.shots["${name}"].bars; })`), frames = Math.round((bars * 10 * fps) / 3);
  const encoder = Bun.spawn(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", rate, "-c:v", "mjpeg", "-i", "-", "-vf", "scale=1920:1080:flags=lanczos:in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "fast", "-crf", "12", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", `${out}/${name}.mkv`], { stdin: "pipe", stderr: "inherit" });
  const began = performance.now(), drawn = Math.min(frames, Math.ceil(Number(to) * fps));
  for (let k = 0; k < frames && k / fps < Number(to); k++) {
    await stage.run(`__film.step(${k ? 1 / fps : 0})`);
    if (k / fps < Number(from)) continue;
    encoder.stdin.write(await stage.picture());
    await encoder.stdin.flush();
  }
  encoder.stdin.end();
  await encoder.exited;
  await Bun.write(`${out}/${name}.json`, JSON.stringify(await stage.run("__film.heard()")));
  console.log(`${name}: ${drawn} frames, ${((performance.now() - began) / drawn).toFixed(0)} ms each, ${await stage.run("__film.waited()")} waits`);
} finally { await stage.close(); }
