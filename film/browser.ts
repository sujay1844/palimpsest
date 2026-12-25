import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const WIDE = 1280, TALL = 720;

/** Changes made to the app on its way to the camera: finer pixels, no trading of sharpness for speed, and a way to tell when the plants are in. */
const EDITS = (ratio: number): [RegExp, string][] => [[/MAX_PIXEL_RATIO = 1\.5/, `MAX_PIXEL_RATIO = ${ratio}`], [/pace > 20 &&/, "false &&"], [/terrain,\s+relief,/, "terrain, plants, relief,"]];

/** A private headless Chrome with one page in it. */
export async function openStage(url: string, ratio: number) {
  const home = mkdtempSync(join(tmpdir(), "film-"));
  const chrome = Bun.spawn([CHROME, "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--no-first-run", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "about:blank"], { stderr: "pipe", stdout: "ignore" });
  let port = "";
  for await (const chunk of chrome.stderr) { port = /ws:\/\/[^:]+:(\d+)/.exec(new TextDecoder().decode(chunk))?.[1] ?? ""; if (port) break; }
  const pages = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const socket = new WebSocket(pages.find((p) => p.type === "page")!.webSocketDebuggerUrl), waiting = new Map<number, { yes: (v: any) => void; no: (e: Error) => void }>(), hear = new Map<string, (p: any) => void>();
  await new Promise((r) => { socket.onopen = r; });
  let id = 0;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data as string), w = waiting.get(m.id);
    if (!w) return hear.get(m.method)?.(m.params);
    waiting.delete(m.id);
    if (m.error) w.no(new Error(m.error.message)); else w.yes(m.result);
  };
  const send = (method: string, params = {}): Promise<any> => new Promise((yes, no) => { waiting.set(++id, { yes, no }); socket.send(JSON.stringify({ id, method, params })); });
  const run = async (expression: string) => {
    const { result, exceptionDetails: wrong } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (wrong) throw new Error(wrong.exception?.description ?? wrong.text);
    return result.value;
  };

  const close = async () => { socket.close(); chrome.kill(); await chrome.exited; rmSync(home, { recursive: true, force: true, maxRetries: 5 }); };
  let wrong = "", edited = false;
  hear.set("Fetch.requestPaused", async ({ requestId, responseHeaders }) => {
    const { body } = await send("Fetch.getResponseBody", { requestId }), source = Buffer.from(body, "base64").toString();
    const missing = EDITS(ratio).filter(([from]) => !from.test(source)), text = EDITS(ratio).reduce((s, [from, to]) => s.replace(from, to), source);
    // Vite may answer once with a page that only says to load again.
    edited = missing.length === 0;
    if (!edited) console.warn(`${missing.map(([from]) => from).join(", ")} not found in ${source.length} characters`);
    await send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: responseHeaders.filter((h: { name: string }) => !/length|encoding/i.test(h.name)), body: Buffer.from(text).toString("base64") });
  });
  hear.set("Runtime.exceptionThrown", ({ exceptionDetails: e }) => console.error("page:", e.exception?.description ?? e.text));
  await Promise.all([send("Page.enable"), send("Runtime.enable"), send("Fetch.enable", { patterns: [{ urlPattern: "*/src/render/index.ts*", requestStage: "Response" }] })]);
  await send("Emulation.setDeviceMetricsOverride", { width: WIDE, height: TALL, deviceScaleFactor: ratio, mobile: false });
  await send("Page.navigate", { url });
  for (let k = 0; !(await run("!!window.__store && !document.querySelector('#genesis')")); k++) {
    if (k % 25 === 24 && !(await run("!!document.querySelector('#genesis .stage')?.textContent"))) await send("Page.navigate", { url });
    if (k > 200) wrong = `The world never grew: ${await run("document.body.innerText.slice(0, 300)")}`;
    if (wrong) { await close(); throw new Error(wrong); }
    await Bun.sleep(200);
  }
  if (!edited) { await close(); throw new Error("The renderer was never prepared for filming"); }
  return {
    run,
    picture: async (type: "jpeg" | "png" = "jpeg") => Buffer.from((await send("Page.captureScreenshot", { format: type, ...(type === "jpeg" && { quality: 96 }), optimizeForSpeed: true })).data, "base64"),
    close,
  };
}
