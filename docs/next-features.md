# Status and next steps

Last updated 2026-12-10. Read this first in a new session.
Hints (buy with coins) are NOT decided – do not build. Star gates were dropped – do not build.

## Done
- **Mobile**: phone layout, touch controls (tap = place/rotate, hold = remove, tap the
  selected piece button = rotate before placing).
- **Links**: `?alla` opens every level (not saved); `?level=42` or `?level=labyrinten`
  opens one level directly, even if locked (ids never shift when levels are reordered).
- **Bridges, train weight, loading/unloading** (former build 1): wooden (max 3) and steel
  (max 6) bridges, water takes only bridges; train weight = 1 + wagons + load; bridge
  collapse; load/unload stations; `deliver: n` goal. Weight is only shown where it matters.
- **Coins**: best coins per level (stars = 1 + coins); the level list shows the total.
  The cosmetic shop (loco/wagon/smoke colours, autumn/winter themes) was removed 2026-12-08
  and will be rebuilt later; old saves get their spent coins back (`spent` is set to 0 and
  `owned`/`equipped` are dropped when a save is loaded). The trains use the fixed `LOOK`.
- **Worlds** (2026-12-08): each group of levels has its own setting; only the drawing
  changes, never the rules. `WORLDS` in `js/game.js` lists where each world starts (by level
  id) and `THEMES` how it looks. Sommarängen (1–12) is unchanged. Höstskogen: autumn colours,
  fallen and falling leaves. Savannen (replaced a harbour/beach world the user did not
  like): golden dry grass with tufts, flat-topped acacias, a muddy waterhole, warm-coloured
  rocks, now and then a few zebras walking across. Vinterfjället: snow, ice floes, snowy spruces, falling snow. Öknen: sand,
  red sandstone, cactuses, an oasis, a tumbleweed now and then. Månen: grey dust with
  craters, crevasses with glowing crystals instead of water (bridges still go over them),
  glass domes and radar dishes instead of trees, no clouds or birds, a starry page with the
  Earth. Storstaden (2026-12-09, the hardest levels): a city at dusk, paving stones with
  manholes and drains, rocks are buildings seen from above (neighbouring rock cells are one
  building with one roof colour, a parapet and a long evening shadow; lit skylights, AC
  units, water tanks, roof gardens), trees are street trees in iron grates, water is a canal,
  warm-to-blue evening light over the board, an evening-sky page.
  The page around the board and the board's edge follow the world (`body[data-world]`).
  Own levels in the editor are always in Sommarängen.
- **Gates and levers**: a gate (`G`) is closed until the train has passed its lever (`K`).
- **Hills** (2026-12-03, graphics redone 2026-12-07): a level's `high` layer marks high ground
  (a raised plateau with a light bevel on its lit north/west edges, a dark one on the south/east
  edges and a soft shadow below; ramps are sloped tracks with side bevels). The train gets up and down only by a ramp (`R`, configured in
  `ramps`); driving straight off or into the high ground crashes. Going up, the train may weigh
  at most 4 (`CLIMB_MAX`), otherwise it slows down, stops, its wheels slip and it rolls back
  (soft failure, "För tungt!"). Going down any weight is fine; the train is slower uphill and
  faster downhill. The ramp shows the weight sign only where weight matters. Solver, human
  tester (`edgeH`, unused ramps count as decoys) and editor know the rules; the verifier also
  reports how many solutions there would be without the climb limit.
- **Two trains** (2026-12-07): `train2` adds a blue train from `a` to `b` (the first train is
  red; both stations of a train get its colour, and the trains are drawn red and blue instead
  of the usual colours). Both leave when Kör is pressed and share track, switches and gates;
  each must reach its own station (entering the other train's station fails), coins count for
  either. `simulate()` is event-driven in time: the train furthest behind moves one cell at a
  time, so switches and levers act in the right order; time is in cells (slower uphill, faster
  downhill). Afterwards the cars of both trains are checked every 0.04 time units and closer
  than 0.55 cells is a crash ("Krock!"). The animation follows a global clock (`run.t`), each
  train's position comes from its schedule. `tools/verify-levels.js` has a joint solver
  (`solveMulti`) with exactly the same timing and collision checks; it reports the number of
  solutions, the closest approach in the best solution and how many solutions there would be
  if trains never crashed. On levels with tunnels the exhaustive search (not the random blind
  runs, so blind steps stay comparable) also prunes with a lower bound: the fewest new pieces
  each train still needs to reach its goal (0-1 breadth-first search through tunnels,
  ignoring directions). It gives identical results, only faster (Ökenfrakt: 6 s instead of
  more than a minute). `tools/difficulty.js` counts unused special cells as decoys for
  two-train levels; `tools/human-tester.js` skips them (it drives one train). The editor does
  not support two trains yet.
- **Three trains** (2026-12-09): `train3` (needs `train2`) adds a green train from `d` to `e`,
  in the same way. `simulate()` and `solveMulti` already handled any number of trains; the
  game got a third colour and name ('gröna'), the verifier the third station pair. On
  three-train levels the exhaustive search also uses the goal-distance bound (see above):
  with three free trains the joint search grows fast, so keep the free area small (walls,
  fixed track).
- **Express** (2026-12-09): `fast: true` in `train`, `train2` or `train3` makes that train
  drive twice as fast (`FAST = 2`; every segment of its schedule carries `v`, which divides
  the segment time, also uphill/downhill and the half start segment). Drawn as a streamlined
  locomotive (white stripe, windscreen, pantograph, no smoke); texts say "snabbtåget". The
  verifier reports "no express" (the level with every train at normal speed).
- **Signal** (2026-12-09): a new piece `signal` (2 orientations, a straight with a signal
  beside it). A train that drives over it stops in the middle for `WAIT_T = 2` (two
  straights' time) and then drives on: segments `sigIn` (edge to centre), `wait` (length 0)
  and `sigOut` (centre to edge). The lamp shows red while a train waits there, otherwise
  green. The verifier reports "signals as straights" (the level with every signal replaced by
  a straight). The editor does not offer signals yet. The free-cell option for signals is only
  tried when signals are left, so the random blind runs of older levels are unchanged.
- **Test levels** (2026-12-09): candidates live in `js/testlevels.js` (in `.gitignore`, so
  never published) and open with `index.html?test` on the local copy. `index.html` loads the
  file only with `?test`; then they replace the level list, are all open, titled "Test n",
  and use their own save key (`tagbanan-test-v1`). On the public site `?test` does nothing.
  A test level may set `world` for its look. Check them with
  `node tools/verify-levels.js js/testlevels.js` before the user plays them; the user picks
  which to keep (they move to `js/levels.js` with a permanent id).
- **Switches the player places** (2026-12-09): pieces `ySwitch` ("Y-växel", two curves out
  of the stem, 8 orientations) and `sideSwitch` ("Växel", straight on and a curve, 16). They
  work like fixed switches: from the stem the first train takes the branch with the arrow,
  then the branches take turns; from a branch a train goes to the stem. `o = 2 * shape +
  first` (`pieceSwitch()` in `js/game.js` and the verifier). R/wheel/tapping the piece button
  turns the shape and keeps the arrow; tapping a placed switch turns its arrow. The idle
  branch is drawn faded; a help line under the pieces appears on levels with switch pieces.
  The verifier tries every switch orientation on a free cell (only while switches are left,
  so the results for older levels are identical, checked on all 53) and reports "switches as
  straights". Switch pieces make the search much bigger: keep boards small.
- **Swapping stations** (2026-12-10): `train2: { ..., swap: true }` and only `A` and `B` on
  the map: red drives A → B and blue B → A on the same line, so they need a passing loop
  (two placed switches) at the right place. A shared station shows both arrows (out for its
  own train, in for the other) and bunting; station arrows are now drawn after all track so
  an arrow sticking into the next cell is not covered. Verifier fix found on these boards:
  the distance bound for several trains now subtracts fixed track and the pieces the other
  trains have placed (`nFixed`, `placed.size`); before, it cut off real solutions on boards
  with long fixed track. Results for the 13 older multi-train levels are unchanged.
- **Saves by level id**: stars/coins are saved per `id`, so levels can be reordered freely
  (old position-based saves are migrated). World boundaries are found by id (`WORLDS`
  in `js/game.js`).
- **57 levels in seven worlds**, ordered by difficulty within each world:
  Sommarängen 1–12 (basics), Höstskogen 13–20 (tunnels, switches, gates), Savannen 21–33
  (bridges, weight, freight), Vinterfjället 34–36 (hills), Öknen 37–42 (two and three
  trains), Månen 43–50, Storstaden 51–57 (2026-12-09: express, signals and the switch piece;
  Rött ljus, Snabbtåget and Rusningstid moved there, then the four test levels joined:
  Centralen, Sidospåret, Bangården, Egen växel, Rött ljus, Snabbtåget, Rusningstid).
  Two-train levels (2026-12-07): 37 Mötet (5.47, second coin added 2026-12-08, rated 2),
  38 Enkelspåret (6.08, rated 3), 39 Vem först? (6.15, rated 4). Each has one solution with a
  clearance of at least 1.6 cells between the trains; the crash rule removes 5 other
  candidates in 37 and 1 in 38.
  40 Turordning (2026-12-08, 8.68, 36 pieces, rated 3.5, "really fun"): built on what made 39 a 4
  (reasoning about which train goes when). The gates are needed (with them always open it
  takes 20 pieces); 2 solutions that differ in one bend.
  41 Ökenfrakt (2026-12-09, 10.49, 27 pieces, rated 2.5: both load stations are obviously
  needed, and then there is only one way): the largest board (12×9),
  with tunnels, two crossings, a wooden and a steel bridge and cargo for both trains. One
  solution; the verifier finds the tunnels, the crossings and the load stations all needed.
  To keep it verifiable the joint solver got a stronger bound on levels with tunnels (see
  below).
  Rusningstid (2026-12-09, 7.30, 19 pieces, blind 4.6 million, **rated 5**, the first 5:
  "the longest I have tried to figure one out"): the first
  three-train level, built on Vem först? (rated 4): all three trains share one track, and
  the switches at its end send them out in turn. One solution; the switches and the
  crossings are needed, and without crashes there would be hundreds of solutions.
  42 Tidtabellen (2026-12-09, 5.79, 19 pieces, **rated 2.5**, moved before Rusningstid and now
  introduces the green train): three trains, the green one drives the shared track the other
  way. "Much easier": green's corner left it only one route, so green set the order, and red
  had to come before blue; after that it was straightforward. Lesson (as with Ökenfrakt): a
  train with only one possible route gives the plan away; every train needs real choices.
  Snabbtåget (2026-12-09, 6.27, 16 pieces, **rated 5**, "a 5 for sure" after solving it; on
  the way: a route with 3 coins, and one with all 4 where the express caught up with the red
  train and crashed): two trains, the blue one is an express. One solution (4 coins). The speed rules out routes rather than being needed by the
  solution: with both trains slow there are 27 solutions, the intended one among them; with the
  express the other 26 crash (game and verifier agree on all 27).
  Rött ljus (2026-12-09, 6.15, 14 pieces, **rated 4**, "fun"): three trains, introduces the
  signal. One solution (2 coins); unsolvable with the signals as straights. Like Vem först?
  (also 6.15, rated 4), the measure underrates delays and order between trains.
  Stars (fixed 2026-12-09): 3 stars only with every coin, 2 with some (same rule as own
  levels). Before, stars were 1 + coins, which gave 3 stars and "Alla mynt!" with 2 of 4 coins
  on Snabbtåget (and 2 of 3 on Tidtabellen); old saves with too many stars are corrected on load.
  Hill levels (2026-12-03, scores from `tools/difficulty.js`, ratings 2026-12-08):
  34 Uppför backen (3.95, rated 1), 35 Över höglandet (5.94, 1.5), 36 Bergsfrakt (7.43, 3) (numbered 27, 32
  and 35 before they moved to Vinterfjället). Each has one solution, and the climb limit is
  needed (without it there are more solutions, or the unload station is not needed). The
  human tester gives up on 35 and 36.
- **Graphics** (2026-12-03, all in `js/game.js`, decoration only): tunnels seen from above;
  train wheels and side rods turn, the train leans in curves, steam when it starts and stops;
  stations with a house, two platforms, people, lamp and flag (people cheer and the bunting
  flutters at the goal when the train arrives); cars tip over in a crash (drawn crash star
  instead of the 💥 emoji); wooden trestle and blue steel truss bridges; trees sway, water
  ripples, cloud shadows, butterflies (not in winter) and now and then a flock of birds.
- **Difficulty tools**: `tools/verify-levels.js` (solvability, the authority),
  `tools/difficulty.js` (calibrated measure), `tools/human-tester.js` (person-like player,
  hidden-complexity and decoy counts). Calibration against one player's ratings of all
  levels is in `docs/human-tester.md`.

## In progress: level editor for players (first version published 2026-12-02)
"🛠️ Mina banor" on the level screen. Code in `js/editor.js`; it reuses the game's board,
drawing and simulation (`parseLevel` / `openLevel` in `js/game.js`, `mode = 'edit'`).
- **Draw**: name, size 4–12 × 3–9, tools grass (eraser), rock, tree, water, coin, start, goal,
  tunnel (up to 4 pairs) and locked grey track. Tap a start/goal/tunnel again to rotate it,
  tap grey track again to change its shape; drag to paint terrain; right-click erases.
- **Test**: the maker solves their own map with unlimited pieces (bridges only if there is
  water) and must take every coin. The pieces the train drove over become the level's `inv`
  (same rule as the built-in levels). Any map change clears `inv` until it is tested again.
- **Save** (user's wish, 2026-12-02): the editor works on a copy; only "💾 Spara" puts it
  into "Mina banor", and Spara is locked until a test run took every coin (3 ⭐), so every
  saved level is solvable. A checklist in the panel shows 1 Rita → 2 Testa (3 ⭐) → 3 Spara;
  tapping the locked Spara explains why. Leaving with unsaved changes asks first (and the
  browser warns on closing the tab). Renaming needs no new test. On own levels 3 ⭐ always
  means every coin (also with more than two coins).
- **Play / share**: tested levels can be played (best stars kept on the level) and shared as
  `?bana=<code>` (level JSON in URL-safe base64, checked carefully when opened). A level
  opened from a link is added to "Mina banor" once, marked 🎁.
- Stored in localStorage key `tagbanan-egna-v1`, separate from the main save. Own levels
  never give coins or stars in the main save (no coin farming).
- Tested in headless Chrome at desktop and phone size (draw, test, pieces counted only on
  the route, play, share link, friend opens it, bad link, built-in levels unchanged).
- **More blocks** (2026-12-03): Växel (tap again cycles the shapes whose ends stay on the map,
  both ways round), Bom (first tap = gate, next tap = its lever, same colour, like tunnels),
  Lastplats (tap cycles load/unload and direction), and train settings (wagons 1–4, crates at
  the start, crates to the goal). The test offers the steel bridge only when the train can be
  heavier than a wooden bridge holds. Share links carry these fields only when used, so old
  links still open; every field is checked when a link is opened.
- **Sound** (2026-12-03): wheel clatter at each new piece of track, steam chuffs and hiss, a
  three-note steam whistle, clapping and cheering at the goal, cracking (wood) or groaning
  (steel) bridges with splash and bubbles, a heavier crash. All generated in `Sound`.
- **Hills in the editor** (2026-12-03): Högland (tap or drag; the first cell decides raise or
  lower; it never removes what stands on a cell) and Backe (only next to high ground with low
  ground behind it; tap again turns it to the next direction that works). A ramp that no longer
  leads up stops the test with an explanation. Share links carry `hi` and `rp` only when used.
- **Share right away** (2026-12-03): after a test with all coins, "🔗 Spara och dela" saves and
  opens the share box; the win box on an own level has "🔗 Dela".
- **Next for the editor**: playtest with a child; undo; maybe a "Tom karta" button.
- 🪙 and 🪨 emoji show as empty boxes on Windows 10 fonts. Do not use them: coins in the UI
  are a CSS coin (`COIN` in `js/game.js`, class `coin-icon`), and the editor draws its tool
  icons on canvas.

## A level that is really difficulty 5
The first 5 (2026-12-09): Rusningstid (now 57), three trains on one shared track (score 7.30).
The second (same day): Snabbtåget (now 56), two trains where the blue one drives twice as fast
(score 6.27); the speed turns routes that would work for slow trains into crashes.
Before it the player's hardest were Superexpressen and Tunnelmästaren (4). Attempts designed with the calibrated measure
(`node tools/difficulty.js`, score = log10(blind)/1.44 + pieces/7.1 + 1.5·decoys):

| Level | Score | Player | Notes |
|---|---|---|---|
| 48 Labyrinten | 11.5 | 3–4 | spoiled: the player was told the tunnels were decoys |
| 49 Nystanet | 9.5 | 3–3.5 | one tunnel was obviously the only way to the goal |
| 50 Ödemarken | 11.2 | 3.5 | designed to keep its difficulty after obvious deductions; "quite tricky" |

Three optimiser rounds all stopped at a score of about 11.5, which the player rates 3–4.
The measure has never seen a 5, so a real 5 probably needs something it does not capture.
The two-train levels may be that: Vem först? (6.15) got 4 and Turordning (8.68) 3.5, both
above what the measure predicts, because they ask for reasoning about order and timing.
Rusningstid confirmed it: a 5 at a score of 7.30. The player first worked out the order
(which train must reach the shared track first, second and third, read from the switches)
and which entrance each train must use, and then had to make the routes take the right
times with the exact pieces (a curve takes about 0.79 of a straight's time, which the game
does not show).
The player on what was hard (2026-12-09): the timing, not the order. Two trains had to be
delayed by exactly the right amount, to arrive in the right order and still not crash.
Next hard levels: make the delays the puzzle (exact pieces, little room for detours), and
keep the order deduction as the entry step.

## Test levels, first round (2026-12-09)
Four candidates were played in the test environment and all were kept ("all of them were
good"); they moved to Storstaden. Scores from `tools/difficulty.js`.
- 51 Centralen (4.70, 13 pieces, rated **2**, the easiest): two trains, express, 2 signals and
  a crossing; one solution. Its tip now introduces the express and the signal.
- 53 Bangården (4.76, 13 pieces, rated **4**): two trains, express, 2 signals; one route.
- 54 Egen växel (6.48, 17 pieces, rated **4**; test name Växeln, renamed because the id
  `vaxeln` was taken): introduces the switch the player places (Y-växel × 2).
- 52 Sidospåret (5.76, 18 pieces, rated **3**; 5 before it was solved, then "wasn't that
  hard": the player had first read the order of the trains the wrong way round), moved to
  second place in Storstaden.
Again the measure underrates order and timing: Bangården 4.76 got a 4.
Ideas tried and dropped: an express added to Rött ljus or Rusningstid (no solution found
within the search limits; red as the express in Rusningstid gave hundreds of solutions).

## Test levels, second round (2026-12-10): swapping stations
Four candidates, all verified and won in the browser, all **dropped** by the user: Test 1
Mötesplatsen (6.06, 7 pieces), Test 2 Snabbmötet (6.62, 11, blue express), Test 3 Tre fickor
(6.76, 12, express and signal), Test 4 Tågbytet (6.76, 12, one solution). The boards were a
straight line A–B between solid rows of buildings with open pockets for a passing loop.
Feedback: too many houses ("it's too much"); 1–3 too easy and straightforward (where to put
the loop is the only question); 4 a bit harder but its solution (a small bump to shift the
timing) "wasn't that nice". The swap feature stays in the game and verifier, unused.
Next time: open boards with real route choices, few buildings, and the swap as one part
of the puzzle, not all of it.

## Zebras and late departure (2026-12-10)
- **Zebra herd** (`herd: { dir, len, speed }`, trail cells `z`, start `Z`): the "circle line"
  idea from the list, drawn as zebras on Savannen. The herd walks round a closed trail for
  ever (one cell per time unit by default); the player can build track across or along the
  trail; a train that touches a zebra crashes ("Akta zebrorna!"). The game and the verifier
  use the same geometric check as between trains (COLLIDE_DIST). The ambient zebras are
  off on herd levels. The verifier runs herd levels through solveMulti (even with one
  train) and reports "no zebras" (solutions without the herd). The human tester skips herd
  levels; tools/difficulty.js counts decoys as for two trains.
- **Late departure** (`delay: n` in train, train2 or train3): the train waits n time units
  in its station; a clock on the station counts down; it whistles when it leaves. The
  verifier reports "no late departure".
- Test levels, third round (rated 2026-12-10): kept Zebrastigen (2), Sen avgång (2.5) and
  Klockan (3), now Savannen 29–31 between Tung leverans and Godsexpressen. Dropped Flocken
  ("didn't do much") and Långa stigen (only two ways into the goal station, matched by the
  two coin choices: two options, one obvious). Found by a random board search (9×7, one
  rectangular trail, a few trees/rocks and coins) that kept boards with 1–3 solutions where
  the zebras rule out most routes. Next: harder zebra levels; the clock (delay) was the
  most fun part, so timing against the herd is worth more than the herd alone.
- Later: a volcano world with lava (the user asked); lava flows could use the same rhythm.

## Switch levers (2026-12-10)
- A fixed switch can have a lever (`lever: [x, y], leverAxis` in its `switches` entry, a K cell).
  Such a switch does not change by itself: it stays on `a` and flips every time a train passes
  the lever (also twice = back again). The lever and a small box at the switch share a colour.
  Game, verifier and human tester agree; the verifier reports "levers do nothing".
- The other branch of every switch is now drawn as faded real track (the grey "dim" style was
  invisible on Storstaden's paving).
- Test levels, fourth round (2026-12-10), all **dropped** by the user: Spaken, Ställverket,
  Torget, Kvarteret, Växelvakten (scores 3.3–6.3, Storstaden look). All too easy: "the switch
  doesn't do much when it is next to the end station". They were random boards with the
  switch right in front of the goal (only branch b led in), so the only question was when to
  pass the lever. The lever stays in the game and verifier, unused. If it comes back: two
  trains, where one train's lever sets the other train's route, away from the goals.

## Water towers (2026-12-10)
- `water: n` in train, train2 or train3: every cell the train drives onto (a station, a
  tunnel = one cell) uses one unit; a cell next to a water tower (V, an obstacle) fills it up
  to n again. With no water left the train stops ("Slut på vatten!", a soft failure). A drop
  above the locomotive shows what is left (red at 2 or less); cells next to a tower have a
  dashed blue frame. Game and verifier agree step by step; the verifier reports "no water
  limit"; the human tester skips water levels.
- Test levels, fifth round (Öknen look, in `js/testlevels.js`, all verified and won in the
  browser, waiting for ratings): Vattentornet (4.44, 14 pieces, water 8), Oasen (5.41, 18,
  water 8), Torkan (5.88, 19, water 6), Tre torn (6.19, 21, water 7), Hettan (5.97, 22,
  water 7). Random 9×7 boards with 1–3 towers, kept when the water cut the solutions from
  63–318 to 1–3.
- Ratings: Vattentornet 1.5, Oasen 1.5 (dropped, too like Vattentornet), Torkan 3, Tre torn
  3.5, Hettan 2 ("because I got the hang of it"). "I liked them all." Open question from the
  user: do children understand water, or should it be coal? Decided: keep water.
- Kept Vattentornet, Torkan, Hettan and Tre torn (in that order, by score); they now open
  Öknen as levels 40–43 (`WORLDS` starts Öknen at `vattentornet`), before the two-train
  levels. Next test: a child playing Vattentornet without help (do they see that the train
  fills up *next to* the tower, and that the drop counts cells?).

## Achievements (2026-12-10)
"🏅 Utmärkelser" on the level screen; a toast when one is earned. Saved in `save.ach`
(key -> true) and `save.stats.crashes`; old saves get the star-based ones silently on load.
Not in the test environment. The list (`achievementList()` in js/game.js, 14 in all):
- Första resan (first level won), one per world (every level of the world won), Tågmästaren
  (every level won).
- Blixtsnabb: a level with at least 15 pieces won within 2 minutes of opening it.
- Rakt på (on sight): a level with at least 10 pieces won with all coins on the first run,
  without removing a piece (Rensa allt counts; turning a placed piece does not).
- Krockkungen: 100 crashes (hard crashes only, not running out of water or stalling on a
  hill; own levels count). Progress shown on the card.
- Plask!: a bridge collapses under a heavy train. Upphunnen: an express's locomotive runs into
  a slower train going the same way (`caughtUp()`; a side-on crash at a junction does not count).
Time and on-sight are tracked only while the level is open (`attempt`), nothing extra saved.

## Vinterfjället, more levels (2026-12-10)
- Test round six (in `js/testlevels.js`, all verified and won in the browser, waiting for
  ratings): Snöbacken (7.55, 19 pieces), Tre toppar (7.79, 22, three plateaus), Fjällstationen
  (8.70, 22), Toppturen (9.06, 23). All harder than the three winter levels (3.95–7.43).
  Random boards with 2–3 plateaus, two ramps each (a plateau with one ramp is a dead end: the
  train cannot turn round), a train of weight 4 or 5 and load stations matched to it (weight 5
  gets an unload, weight 4 a load); coins tried several times per solvable base board. Unused
  load stations whose track would lead off the map or into an obstacle were turned.
- Ratings: Snöbacken dropped (a ramp led to a dead end, so the bottom plateau was unusable),
  Tre toppar 2 (kept as level 39, before Bergsfrakt, after the user's edit: one load station
  removed, the other turned; same single solution), Fjällstationen and Toppturen 1.5 (dropped).
  Bergsfrakt is still the best winter level; random hill boards are too easy to read.
- Test round seven, Bergsfrakt style (in `js/testlevels.js`, all verified and won in the
  browser, waiting for ratings): Toppstugan (5.85, 21 pieces), Snöskredet (7.45, 20), Åsen
  (7.81, 18, hand-drawn: a ridge across the board), Fjällbyn (7.98, 23), Glaciären (8.49, 24).
  Compact 9×6 boards with 1–2 plateaus, kept only when every ramp is used, at most one load
  station is left over and loading or unloading is needed in the right order.
- Ratings (2026-12-11): all five "very easy", all dropped. The player's reason: whether you
  must unload before a ramp is easy to work out, so climbing plus cargo is not enough for a
  level on its own. Hills need a second train.
- Test round eight, two trains on a hill (in `js/testlevels.js`, verified and won in the
  browser, waiting for a rating): Fjälltåget (6.76, 22 pieces, 2 solutions; 30 if the trains
  never crash, none with the hill flattened, so the slow climb is part of the timing) and
  Backkrönet (4.83, 16 pieces, 2 solutions; 6 if the trains never crash, 66 with the hill
  flattened; no late departure). Both: a fixed network of four switches, the player builds
  only the red train's route. Tried and dropped: the blue train as an express (no solution
  at any delay), a plateau without coins (8–58 solutions: the route over the hill is too
  free), and a head-on meeting at a passing loop (tiny boards, crashes never mattered).
- Ratings (2026-12-11): both "fun", **3** each, kept: Backkrönet (41) and Fjälltåget (42) end
  Vinterfjället after Bergsfrakt. Two trains made the hills work where hills plus cargo did not.
- Two trains on hills, earlier attempts: Random blue stations added to these boards were almost
  always unsolvable or too big to search (even with crossings allowed, which they need when
  the routes cross). Next: give the blue train fixed track over the ridge (it becomes traffic to
  time around), which keeps the search small.

## Stops and coupling (2026-12-13)
- New cell H = a stop (hållplats) of the red train, configured in `stops: [{ at, axis, pick, drop }]`
  and numbered in list order. Straight fixed track with a platform and a number sign. The red train
  halts (WAIT_T, like a signal) only at its next stop; it drives straight through any other stop,
  and other trains always drive through. Reaching the goal with stops left is a soft failure
  ("Missad hållplats!", reason `stops`). The sign turns into a green tick when the stop is made.
- `pick: n`: n parked (green) wagons wait beside the track and slide on to the back of the train
  during the halt. `drop: n`: the last n wagons slide off to dashed spaces and stay there (crates
  on them stay too). Wagons change weight (bridges, hills) and length (crashes); `deliver` may use
  wagons coupled on the way.
- Game: `stopAt`, `tr.wagons`/`tr.next` in stepTrain, `stopEv` on the wait segment, `wev` in the
  plan, `wagonsAt(p, t)` for drawing and crashes, `wagonColours()` (coupled wagons keep their
  colour), `drawStop()`, `Sound.stop()`. Verifier: the same in solve and solveMulti (the wagon
  count changes when the wait starts), diagnostics "no stops" and "no coupling" (`_noCouple`). All
  67 existing levels give exactly the same verifier output as before. The human tester skips stop
  levels; the editor has no stops yet.
- Test round (in `js/testlevels.js`, all verified and won in the browser, waiting for ratings):
  Hållplatsen (7.06, 23 pieces, 1 solution) and Rundturen (7.15, 24, 2): stops only.
  Vagnhämtning (7.26, 24, 2): two wagons coupled at stop 1. Vagnbytet (6.94, 23, 2): two wagons
  left at stop 1, two coupled at stop 3.
- Ratings (2026-12-13), all kept, at the start of Storstaden (which now starts at `rundturen`, before
  the two-train levels): Rundturen (61) 3 "fun", Hållplatsen (62) 3.5 "a little bit difficult",
  Vagnhämtning (63) 3 "fun", Vagnbytet (64) 2 (played last; "more straightforward"). Rundturen
  got the long explanatory tip because it now comes first. In the city look the river is a canal. Found by a generator (random boards, stops with open
  ends, kept when 1–2 solutions and the stops and the coupling clearly matter).

## Vulkanen and stone bridges (2026-12-14)
- New world look `lava` (Vulkanen, after Storstaden, starts at `askdalen`): dark basalt with
  glowing cracks, the water (`~`) is flowing lava with bubbles, trees are small smoking volcanoes,
  embers rise and ash drifts down, a dark red page. The achievements list skips worlds without
  levels (so a world can be added for test levels first).
- New piece `stoneBridge` (Stenbro): a bridge with no weight limit that holds for one train
  only. It crumbles when the last car of the first train has left it (rubble, sound); a train
  that reaches it later falls into the lava (soft failure without a crash star, reason
  `crumbled`, "Bron var borta!"). Game: `sh.stone` in simulate (also in the loop key),
  `tailClearT()`, `run.stones`, `drawStoneArch()`, `drawRubble()`. Verifier: a shared set of
  crossed stone bridges in solve and solveMulti (trains move in time order there), diagnostics
  "bridges hold" and "hold with one fewer" (`_noCrumble`). All 71 levels give the same verifier
  output as before.
- Design note: with straights, curves and crossings only, a train can never come back to a cell
  it has crossed (tracks only merge at switches), so the crumbling matters only where trains
  share track through switches: in practice, levels with two or more trains.
- Test round, all two-train levels with fixed switches, rated 2026-12-14: Stenbron (4.92, 17
  pieces, 1 solution) 3.5, kept as level 72 and the start of Vulkanen; Heta spåret (5.76, 19, 1) 3,
  kept as level 73; Lavafloden (5.35, 22, 2) and Två floder (5.71, 20, 2) 1.5 each, dropped: the
  bridge count and the narrow places showed where the bridges go, with no twist. What worked: a
  switch that misleads about which train should take the short crossing.
- (First round.) Vulkanen had only two levels then; more were wanted. Keep the misleading-switch idea and vary
  the style (Heta spåret was solved fast because it is like Stenbron).
- Second round, three trains on big lava boards, rated 2026-12-14: Lavaön (10.22, 31 pieces, 2
  solutions, 2 decoys) 2.5, kept as level 74: a fixed corridor that is not used made it harder.
  Lavasjön (6.41, 27) and Tre strömmar (6.51, 24) 1 each, dropped: each train simply drives its own
  obvious way, the trains never interact, there is never a question of which train takes which
  fixed track, and the delays mean nothing because nothing needs timing. Lesson: the
  "hold with one fewer" check alone does not make the crumbling felt. A good candidate also needs
  real interaction: "no late departure" or "trains never crash" must change the result, and the
  fixed tracks must pose a choice (some go unused, or two trains want the same one).
- Third round, hand-designed on one corridor board (merge + alternating split per corridor, no
  delays), rated 2026-12-14: Glödbanan (7.22, 25 pieces) 1.5, dropped: two stone bridges showed at
  once where they go, and the split's arrow showed that red must go before green. Askdalen (10.03,
  25) 2, then kept as the first Vulkanen level (level 72, before Stenbron; WORLDS start `askdalen`). The user wants lava levels with more
  crossings: many possible crossing places, so the bridge count gives nothing away.

- Fourth round, crossings, rated 2026-12-15. Method that keeps the verifier fast: solve by hand,
  give the exact inventory, enumerate all solutions without coins (scratchpad coinpick.js), then
  pick coins that leave one solution. Kept: Lavaflätan (now level 78; 2 trains, goals swapped, two
  irregular lava rivers, 27 pieces, 1 cross, 7.97) 3.5, "several ways seem possible but many have
  a flaw"; Trekorset (level 76; 3 trains from the top, all goals swapped, 3 crosses, 28 pieces,
  7.82) 2, fun but solved quickly. Big three-train boards with crossings (11x7, 36-39 pieces)
  hit the verifier's search limit and were dropped. Timing never mattered in Trekorset (no
  delay variant changed it); in Lavaflätan the crash rule removes 3 of 4 solutions.

- Fifth round, head-on crossings, rated 2026-12-16/17: Askmötet 4.5, Glödtrappan 4.5 (solved on a
  later try), Smältsjön 3.5, Mötesplatsen 3. The best ratings so far in Vulkanen. Kept, spread
  out in Vulkanen: Smältsjön (77, before Lavaflätan), Askmötet (79), Glödtrappan (80, the finale);
  Mötesplatsen dropped. All four are
  10x7, two lava rivers, red from the top-left corner to the bottom-right, blue from the top-right
  to the bottom-left, 1 cross, 27-29 pieces. The user would not keep all four: too similar to each other. Next round: vary the layout.
  Method: scratchpad r5/gen6.js draws random two-river maps, enumerates every solution once with
  a generous inventory, and keeps solutions where 3 coins leave one solution and both trains only
  ever move towards their goals (staircase routes, no hooks or filler bumps, like Lavaflätan).
  r5/sweep.js tries piece sets in parallel; the solver treats `inv` as a maximum, so the chosen
  solution must use every piece.

## Level generator (2026-12-17)
- `tools/generate-levels.js` turns the fifth round's scratch method into a tool. Workers draw
  random boards for a mix of layouts (`head` = trains drive towards each other, `same` =
  Lavaflätan; `cross` = red left to right, blue top to bottom, is experimental: its open grass
  corner makes the search hit the limit), list every solution once with a
  generous inventory, and keep solutions that follow the staircase rule, that 3 coins make unique,
  and (ranked higher) where the crash rule removes solutions. The shortlist is spread over the
  layouts (one round of one template was "too similar"), checked with verify-levels and
  difficulty, and written to `js/testlevels.js` as "Kandidat 1..n" with ids `gen-<layout>-<seed>`;
  give kept levels a Swedish name, a tip and a permanent id. Solutions go to a report file.
  A 5-minute search on 14 workers plus the checks took about 16 minutes and gave 3 verified
  candidates (about 21 boards searched, 13 candidates found).
- The verifier's `solve` got two opt-in flags for tools: `_all` (return every solution) and
  `_deep`; normal verification is unchanged.
- New layouts or worlds: add an entry to LAYOUTS (stations, staircase directions, rivers). Ideas:
  a third train, delays, a lake with islands.

## Next steps
1. **Every level is rated** (2026-12-08). New levels: playtest and add the rating to
   `docs/human-tester.md`. Do not reveal how a new level is built (decoys, traps, solution)
   before it is played. The way to a 5 that worked: several trains, order and timing on
   shared track (Rusningstid).
2. **Mistake-cost measure**: how many pieces must change to turn a typical wrong attempt
   into the solution. The player's own description of what is hard: a wrong choice that is
   only discovered far along (Långa vägen) versus one fixed on the spot (Slalom).
   Then design for it.
3. **Reorder Månen** (the old Mästare group) by the measure and the ratings (the two 4s are in the
   middle of the group now).
4. **Ratings from a child** (the target group is 8–12), all the more because the adult
   player's ratings drift lower as they learn the patterns: they may find mechanics harder
   than the adult player, who rated the whole Expert group (now Höstskogen) 1.
5. **Vulkanen** (levels 72-80, nine levels): head-on crossings rated best (4.5); a new round should
   try a different layout, not more boards of the same template. Then rebuild the shop (removed 2026-12-08). Worlds could also get their own sounds
   (waves, wind, a hum on the Moon); the user wants the looks first.

## How new levels were designed (for reference)
Hand-drawn base map → an optimiser mutates trees, rocks and coins, re-solves each time and
keeps changes that raise the score, with hard rules: all coins, inventory = exactly the
solution's pieces, 1–2 solutions, nothing blocking tunnel openings, switch exits or gates,
the level's main mechanic must be needed. The optimiser scripts were temporary; rebuild
them from this description and `tools/difficulty.js` if needed.

## Rules (unchanged)
- No dependencies, static site only. UI text Swedish, code English.
- All levels must pass `node tools/verify-levels.js` before commit.
