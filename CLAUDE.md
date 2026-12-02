# Tågbanan

Train track puzzle game for kids (8–12). Static site on GitHub Pages: plain HTML/CSS/JS, no build step, no server, no database.

Start a new session by reading `docs/next-features.md` (status, what is in progress, next steps).

## Structure
- `index.html`, `css/style.css` – page and UI
- `js/levels.js` – all levels (map legend and level format at the top of the file)
- `js/game.js` – game logic, simulation, canvas drawing (all graphics drawn in code), saves, shop
- `js/editor.js` – level editor for players ("Mina banor"): draw, test, play and share own levels by link
- `tools/verify-levels.js` – solver that checks every level; the authority on solvability
- `tools/difficulty.js` – calibrated difficulty measure: `node tools/difficulty.js [js/levels.js] [numbers or ids]`
- `tools/human-tester.js` – person-like player; reports hidden complexity and decoys: `node tools/human-tester.js [js/levels.js] [numbers]`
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
- Groups (Basics, Expert, Godståg, Mästare) start at the level ids in `GROUP_START` in `js/game.js`. Within a group, levels get harder; a new group may start easy again.
- Inventory = exactly the pieces of the solution. Never make a level easier by adding pieces; redesign the map or move the level instead.
- Level 11 "Långa vägen" (now level 12) must not be changed.
- A level's main mechanic must be needed (check the verifier's "without …" diagnostics). Decoys must look usable: no blocked tunnel openings or switch exits.
- Difficulty: use `tools/difficulty.js` (log blind steps + pieces + decoys), not the human tester's score, which overrates visible rules (weight, gates, switches).
- Playtesting: the user rates new levels 1–5. Never reveal a new level's solution, decoys or traps before it has been played. Links: `?level=<number or id>`, `?alla` opens everything.
- Shop prices are not tied to the number of coins; do not add shop items for new levels.
