import { $ } from "bun";

/** bun film/cut.ts [folder of shots] [film]: joins the shots, plays the score to them, and puts the two together. */
const [from = "out/film", to = "film/palimpsest.mp4"] = process.argv.slice(2);
const ORDER = ["seed", "history", "dive", "growth", "why", "lost", "night", "out", "midwinter", "tennica", "hollyking", "title"];

const starts: Record<string, number> = {}, notes: { at: number }[] = [];
let length = 0;
for (const name of ORDER) {
  starts[name] = length;
  notes.push(...((await Bun.file(`${from}/${name}.json`).json()) as { at: number }[]).map((n) => ({ ...n, at: n.at + starts[name]! })));
  length += Number(await $`ffprobe -v error -show_entries format=duration -of csv=p=0 ${from}/${name}.mkv`.text());
}
await Bun.write(`${from}/cues.json`, JSON.stringify({ starts, notes, length }));
await Bun.write(`${from}/list.txt`, ORDER.map((name) => `file '${name}.mkv'`).join("\n"));
await $`python3 film/score.py ${from}/cues.json ${from}/score.wav`;
await $`ffmpeg -y -loglevel error -f concat -safe 0 -i ${from}/list.txt -i ${from}/score.wav -af volume=-0.5dB -c:a aac -b:a 224k -c:v libx264 -preset slow -crf 20 -profile:v high -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart -shortest ${to}`;
console.log(`${to}: ${length.toFixed(1)} s, ${(Bun.file(to).size / 1e6).toFixed(0)} MB`);
