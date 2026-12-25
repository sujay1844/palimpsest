import { createTowns } from "./city";
import { createLights } from "./city/lights";
import { createShips } from "./city/ships";
import { createView } from "./render";
import { createDeep } from "./render/deep";
import { showGenesis } from "./render/genesis";
import { startUi } from "./ui";
import { etymologist } from "./ui/etymology";
import { growInWorker, watchDrift } from "./worker/grow";

const seed = new URLSearchParams(location.search).get("seed") ?? "palimpsest";
const canvas = document.querySelector<HTMLCanvasElement>("#planet")!, root = document.querySelector<HTMLElement>("#ui")!;

async function start(): Promise<void> {
  const genesis = showGenesis(document.querySelector<HTMLElement>("#genesis")!);
  watchDrift(seed).then(genesis.drift, console.error);
  const { world, relief, works } = await growInWorker(seed, genesis.progress), view = await createView(canvas, world, relief, works);
  const { grid, history: { settlements } } = world, towns = createTowns(view, settlements, (p) => grid.nearest(p[0]!, p[1]!, p[2]!), works), lights = createLights(view, settlements), deep = createDeep(view, world.tectonics), ships = createShips(view, world);
  await genesis.finish();
  const store = startUi(root, canvas, view, world, etymologist(world));
  store.subscribe(({ year }, before) => {
    if (year === before.year && year === shown) return;
    shown = year;
    deep.setYear(year);
    view.setYear(settlements, year);
    towns.setYear(year);
    lights.setYear(year);
    ships.setYear(year);
  });
  Object.assign(window, { __world: world, __towns: towns, __store: store });
}
let shown = NaN;

start().catch((error: unknown) => {
  console.error(error);
  document.querySelector("#genesis .stage")!.textContent = `Something went wrong: ${error instanceof Error ? error.message : String(error)}`;
});
