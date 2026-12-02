# Tågbanan

Train track puzzle game for kids (8–12). Static site on GitHub Pages: plain HTML/CSS/JS, no build step, no server, no database.

## Structure
- `index.html`, `css/style.css` – page and UI
- `js/levels.js` – all levels (map legend at the top of the file)
- `js/game.js` – game logic, simulation and canvas drawing (all graphics are drawn in code, no image files)
- `tools/verify-levels.js` – solver that checks every level
- `tools/human-tester.js` – rates how hard a level feels to a person (greedy player with restarts); run `node tools/human-tester.js [js/levels.js] [level numbers]`. The verifier stays the authority on solvability

## Rules
- UI text is Swedish. Code, comments and docs are English.
- Every level must be solvable with all coins using exactly its `inv` pieces. Run `node tools/verify-levels.js` after any change to `levels.js` or the game rules. All lines must say OK.
- Keep it dependency-free: no frameworks, no npm packages in the game itself.
- Test in a browser before committing (open `index.html` or run a local server).
- Small commits with clear messages. Push to `main` publishes the site.
