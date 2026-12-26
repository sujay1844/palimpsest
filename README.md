# Palimpsest

A living planet in the browser, grown from one word. Continents drift, mountains rise and wear down, rivers find the sea, and people spread, talk, trade, build and burn for six thousand years. Then you can fly from orbit to street level and ask any place **why**.

<p align="center">
  <a href="https://palimpsest-delta.vercel.app"><img src="docs/try.svg" alt="Try now" width="360"></a>
</p>

https://github.com/user-attachments/assets/1d7c9351-f4ed-45cc-b415-effe9f9e23eb

![Realms from orbit, with the reasons beneath one town](docs/1.jpg)

| | |
|---|---|
| ![Continents drifting, plate seams glowing](docs/2.jpg) | ![A city by night](docs/3.jpg) |
| ![A walled city on a river, among its fields](docs/4.jpg) | ![A lost city under the jungle](docs/5.jpg) |

## Run it

```bash
bun install
bun run dev
```

Open <http://localhost:5199>. Any word grows its own world: `?seed=midwinter`, or type one beside the title. The same word always grows the same world. It needs WebGL 2 and takes ten to fifteen seconds to grow.

## Things to try

- **Take the tour.** It picks the city with the richest story in this world and tells it from the first crust to tonight's lamps.
- **Click a town and read down its “Why?”.** Every entry rests on the one below it, down to the birth of the planet. Click an entry to go there, and to that year.
- **Press play** (space) and watch 250 million years of drift, then 6,000 years of realms.
- **Read a name.** Each town's name has a meaning, a language and a history of sound changes.
- **Drag the hour and season dials.** Snow comes down from the poles, and lamps come on.
- **Press G near the ground** to walk.

| | |
|---|---|
| Drag | Spin the globe from afar, look around near the ground |
| Scroll | Fly up and down |
| W A S D, Q E | Fly or walk, sink or rise (Shift to hurry) |
| G | Walk or fly |
| Space | Play or pause history |

## How it works

**[How the world works](docs/world.md)** explains the rules: plates, climate, why towns grow where they do, wars, plagues, and how names change.

Everything is made from the seed by code. There are no image, model or data files, and the only library is three.js.

| | |
|---|---|
| `src/core` | Random numbers, noise, the geodesic grid, and the `Chronicle`: an append-only record in which every event must cite earlier ones, so “why?” always ends |
| `src/sim` | Plates, erosion, climate, rivers, languages with sound laws, then history in ten-year turns |
| `src/render` | Terrain patches from orbit to pebble, air, clouds, plants, shadows, the drifting globe |
| `src/city` | Town plans on real ground along real roads, buildings by climate, people, smoke, ships |
| `src/ui` | Timeline, search, inspector, “Why?”, labels, the tour |
| `src/worker` | The world, the ground and the towns are all built off the main thread |

## The film

`film/` makes the demo video from the running app. It stops the clock, draws each frame when everything in view has loaded, and photographs it, so the film is smoother and sharper than live play. History also runs faster than it does live. The score is computed too, and each headline rings a note in it. It needs Chrome, ffmpeg and Python with numpy.

```bash
bunx vite --port 5201 --strictPort
bun film/record.ts seed          # once for each shot listed in film/cut.ts
bun film/cut.ts                  # writes film/palimpsest.mp4
```

`bun test` runs the checks and `bun run build` makes a static site in `dist`. `scripts/` prints maps and tables of the simulation without a browser.
