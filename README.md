# Tågbanan

A train track puzzle game for kids (8–12). Build track so the train reaches the station; collect coins for stars.

Pure HTML/CSS/JavaScript. No build step, no server code, no database. Progress is saved in the browser (`localStorage`).

## Run locally
Open `index.html` in a browser.

## Publish on GitHub Pages
1. Push this folder to a GitHub repo (files at the repo root).
2. Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)`.
3. The game is live at `https://<user>.github.io/<repo>/`.

## Add a level
Edit `js/levels.js`. The map legend is documented at the top of the file.

To check that all levels are solvable with all coins (needs Node):
`node tools/verify-levels.js`
