# Batalla a l'hort

A turn-based artillery game in pixel art, in Catalan. Two players share one computer or tablet, with keys, fingers or controllers, and each leads a team of calçots, turnips or carrots.
The rules are written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. TypeScript and [PixiJS](https://pixijs.com) draw, play sound and read the keys.

## Play

```sh
npm install
npm run dev
```

The compiled rules are in `public/sim.wasm`, so playing needs no Blood. Add `?seed=36` to the address to play a certain map. The map also decides the landscape: sunset at Montserrat, morning in the Pyrenees, the coast or night.

A controller joins when you press a button on it. One plays for both teams; with two, each plays for its own team.

To play on a tablet in the same network, run `npm run dev -- --host` and open the `Network` address there. The buttons for fingers show up at the first touch.

Every push to `main` goes live on Vercel.

## Change the rules

```sh
npm run setup:blood   # once: installs the version in .blood-version into .toolchain/
npm run test:sim      # tests in Blood
npm run build:sim     # compiles sim/ to public/sim.wasm
npm test              # plays whole random games against the compiled module
```

This needs Clang 16 or newer and `wasm-ld`, from lld or from Rust.

## How it fits together

| Path | What is in it |
|---|---|
| `sim/` | Everything that decides the game: map, walking, rope, shots, damage, turns |
| `src/sim.ts` | Reads the `World` struct of `sim/core.blood`. Change both together. |
| `src/view.ts` | Draws the world and moves the camera |
| `src/veggies.ts`, `src/scenery.ts`, `src/terrain.ts`, `src/art.ts` | The art. All of it is made in code, with the tools in `src/pix.ts`. |
| `src/main.ts`, `src/keys.ts`, `src/pads.ts`, `src/sound.ts` | Loop, menus, input and sound |

`sim/` uses whole numbers only and has no clock and no outside randomness, so the same seed and keys always give the same game. Online play can rely on that and send only the keys. Keep floats and anything that is only for show out of `sim/`.

`build:sim` uses `--opt s`, because Clang 23.1.0 to 23.1.7 can miscompile loops at higher levels.
