# Batalla a l'hort

A turn-based artillery game in pixel art, in Catalan. Two to four players share one computer or tablet, with keys, fingers or controllers, or each uses their own phone. Each leads a team of calçots, turnips, carrots or aubergines: four vegetables each for two players, three for three and two for four.
The rules are written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. TypeScript and [PixiJS](https://pixijs.com) draw, play sound and read the keys.

## Play

```sh
npm install
npm run dev
```

The compiled rules are in `public/sim.wasm`, so playing needs no Blood. Add `?seed=36` to the address to play a certain map. The menu offers the landscapes: sunset at Montserrat, morning in the Pyrenees, the coast or night. With “Sorpresa” the map decides.

A controller joins when you press a button on it. One plays for all teams; with one for each team, each plays for its own.

To play on a tablet in the same network, run `npm run dev -- --host` and open the `Network` address there. The buttons for fingers show up at the first touch.

Every push to `main` goes live on Vercel.

## One phone each

One phone creates a game and shows a QR code and four letters; up to three others scan or type them. The phone that created it starts the game when everybody is in. The players can also be far apart: “Envia l’enllaç” shares the link of the game through any messaging app, or copies it on a computer. There are no accounts and no names. After a reload each phone goes back to its game. A player who is silent for 12 seconds loses the turn, the vegetables of a player who leaves go too while the others play on, and a game is deleted a day after its last move.

Every phone runs the whole game. The one whose turn it is adds its input to a list in Postgres (Neon), four times per second, and the others follow that list with [Neon Realtime](https://neon.com/docs/realtime/overview) and plays it back. `api/index.ts` runs on Vercel and only checks who may write next. All phones must have the same `sim.wasm`, so a release that changes the rules ends the games that are open.

To work on it, create the tables of `api/schema.sql` in a Neon project with Realtime on, allow the origin `http://localhost:5199`, put `DATABASE_URL`, `NEON_REALTIME_URL` and `NEON_REALTIME_SECRET` in `.env.local` and run `npm run dev -- --port 5199`.

## Change the rules

```sh
npm run setup:blood   # once: installs the version in .blood-version into .toolchain/
npm run test:sim      # tests in Blood
npm run build:sim     # compiles sim/ to public/sim.wasm
node scripts/icons.ts # draws the icons in public/ again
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
| `src/duel.ts` | A game on several phones: what to send, what to play back, who is away |
| `src/net.ts`, `api/` | Requests, the live list of events, and the server |
| `src/main.ts`, `src/keys.ts`, `src/pads.ts`, `src/sound.ts` | Loop, menus, input and sound |
| `src/music/` | Three songs, made with Eleven Music v2.5; each game plays the next one. `src/sound.ts` has the points where they repeat. |

`sim/` uses whole numbers only and has no clock and no outside randomness, so the same seed and keys always give the same game. Online play relies on that and sends only the keys. Keep floats and anything that is only for show out of `sim/`.

`build:sim` uses `--opt s`, because Clang 23.1.0 to 23.1.7 can miscompile loops at higher levels.
