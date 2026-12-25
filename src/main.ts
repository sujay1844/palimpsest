import { createView } from "./render";
import { growInWorker, watchDrift } from "./worker/grow";
import { showGenesis } from "./render/genesis";

const seed = new URLSearchParams(location.search).get("seed") ?? "palimpsest";
const canvas = document.querySelector<HTMLCanvasElement>("#planet")!, root = document.querySelector<HTMLElement>("#ui")!;

async function start(): Promise<void> {
  const genesis = showGenesis(document.querySelector<HTMLElement>("#genesis")!);
  watchDrift(seed).then(genesis.drift, console.error);
  const { planet, relief } = await growInWorker(seed, genesis.progress), view = await createView(canvas, planet, relief);
  await genesis.finish();
  startUi(view, planet, root);
}

/** The interface goes here: `view` is running and `planet` is complete. */
function startUi(_view: Awaited<ReturnType<typeof createView>>, _planet: Awaited<ReturnType<typeof growInWorker>>["planet"], _root: HTMLElement): void {}

start().catch((error: unknown) => {
  console.error(error);
  document.querySelector("#genesis .stage")!.textContent = `Something went wrong: ${error instanceof Error ? error.message : String(error)}`;
});
