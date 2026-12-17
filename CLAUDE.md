# Tågbanan

Train track puzzle game for kids (8–12). Static site on GitHub Pages: plain HTML/CSS/JS, no build step, no server, no database.

Start a new session by reading `docs/next-features.md` (status, what is in progress, next steps).

## Structure
- `index.html`, `css/style.css` – page and UI
- `js/levels.js` – all levels (map legend and level format at the top of the file)
- `js/game.js` – game logic, simulation, canvas drawing (all graphics drawn in code), worlds, saves
- `js/editor.js` – level editor for players ("Mina banor"): draw, test, play and share own levels by link
- `tools/verify-levels.js` – solver that checks every level; the authority on solvability
- `tools/difficulty.js` – calibrated difficulty measure: `node tools/difficulty.js [js/levels.js] [numbers or ids]`
- `tools/human-tester.js` – person-like player; reports hidden complexity and decoys: `node tools/human-tester.js [js/levels.js] [numbers]`
- `tools/generate-levels.js` – level generator (two-train lava crossings so far): random boards, all solutions, rating-based filters, verify, writes `js/testlevels.js`: `node tools/generate-levels.js --minutes 10 --pick 4` (options at the top of the file; solutions go to a report file, never shown to the player)
- `docs/next-features.md` – status and next steps
- `docs/human-tester.md` – how difficulty is measured, and calibration against real play

## Rules
- UI text is Swedish. Code, comments and docs are English.
- Every level must be solvable with all coins using exactly its `inv` pieces. Run `node tools/verify-levels.js` after any change to `levels.js` or the game rules. All lines must say OK.
- Keep it dependency-free: no frameworks, no npm packages in the game itself.
- Test in a browser before committing (open `index.html` or run a local server).
- Small commits with clear messages. Push to `main` publishes the site.

## Levels
- Every level has a stable `id`. Never change an id: saves (stars, coins) are keyed by it. Order can change freely.
- Groups are worlds (Sommarängen, Höstskogen, Savannen, Vinterfjället, Öknen, Månen, Storstaden, Vulkanen) that start at the level ids in `WORLDS` in `js/game.js`. A world changes only the drawing, never the rules; levels 1–12 (Sommarängen) keep their look. Within a world, levels get harder; a new world may start easy again.
- Inventory = exactly the pieces of the solution. Never make a level easier by adding pieces; redesign the map or move the level instead.
- Level 11 "Långa vägen" (now level 12) must not be changed.
- A level's main mechanic must be needed (check the verifier's "without …" diagnostics). Decoys must look usable: no blocked tunnel openings or switch exits.
- Difficulty: use `tools/difficulty.js` (log blind steps + pieces + decoys), not the human tester's score, which overrates visible rules (weight, gates, switches).
- Playtesting: the user rates new levels 1–5. Never reveal a new level's solution, decoys or traps before it has been played. Links: `?level=<number or id>`, `?alla` opens everything.
- Test levels: candidates go in `js/testlevels.js` (in `.gitignore`, never published), played on the local copy with `index.html?test` (own save, not mixed with the game). Every test level must pass `node tools/verify-levels.js js/testlevels.js` before the user plays it. The user picks which to keep; those move to `js/levels.js` with a permanent id.
- The shop is removed and will be rebuilt later; coins are still collected. Do not add shop items for new levels.
