# Status and next steps

Last updated 2026-12-02. Read this first in a new session.
Hints (buy with coins) are NOT decided – do not build. Star gates were dropped – do not build.

## Done
- **Mobile**: phone layout, touch controls (tap = place/rotate, hold = remove, tap the
  selected piece button = rotate before placing).
- **Links**: `?alla` opens every level (not saved); `?level=39` or `?level=labyrinten`
  opens one level directly, even if locked (ids never shift when levels are reordered).
- **Bridges, train weight, loading/unloading** (former build 1): wooden (max 3) and steel
  (max 6) bridges, water takes only bridges; train weight = 1 + wagons + load; bridge
  collapse; load/unload stations; `deliver: n` goal. Weight is only shown where it matters.
- **Coins and cosmetic shop** (former build 2): best coins per level, balance = earned −
  spent; loco/wagon/smoke colours and autumn/winter themes. Prices are no longer tied to the
  number of coins; the shop will be remade later.
- **Gates and levers**: a gate (`G`) is closed until the train has passed its lever (`K`).
- **Saves by level id**: stars/coins are saved per `id`, so levels can be reordered freely
  (old position-based saves are migrated). Group boundaries are found by id (`GROUP_START`
  in `js/game.js`).
- **41 levels in four groups**, ordered by difficulty within each group:
  Basics 1–12, Expert 13–20, Godståg 21–33, Mästare 34–41.
- **Difficulty tools**: `tools/verify-levels.js` (solvability, the authority),
  `tools/difficulty.js` (calibrated measure), `tools/human-tester.js` (person-like player,
  hidden-complexity and decoy counts). Calibration against one player's ratings of all
  levels is in `docs/human-tester.md`.

## In progress: a level that is really difficulty 5
No level has been rated 5 yet. The player's hardest so far: Superexpressen and
Tunnelmästaren (4). Attempts designed with the calibrated measure
(`node tools/difficulty.js`, score = log10(blind)/1.44 + pieces/7.1 + 1.5·decoys):

| Level | Score | Player | Notes |
|---|---|---|---|
| 39 Labyrinten | 11.5 | 3–4 | spoiled: the player was told the tunnels were decoys |
| 40 Nystanet | 9.5 | 3–3.5 | one tunnel was obviously the only way to the goal |
| 41 Ödemarken | 11.2 | **not played yet** | designed to keep its difficulty after obvious deductions |

Three optimiser rounds all stopped at a score of about 11.5, which the player rates 3–4.
The measure has never seen a 5, so a real 5 probably needs something it does not capture.

## Next steps
1. **Playtest Ödemarken** (level 41) and add the rating to `docs/human-tester.md`.
   Do not reveal how a new level is built (decoys, traps, solution) before it is played.
2. **Mistake-cost measure**: how many pieces must change to turn a typical wrong attempt
   into the solution. The player's own description of what is hard: a wrong choice that is
   only discovered far along (Långa vägen) versus one fixed on the spot (Slalom).
   Then design for it.
3. **Reorder the Mästare group** by the measure and the ratings (the two 4s are in the
   middle of the group now).
4. **Ratings from a child** (the target group is 8–12): they may find mechanics harder
   than the adult player, who rated the whole Expert group 1.
5. Later: remake the shop.

## How new levels were designed (for reference)
Hand-drawn base map → an optimiser mutates trees, rocks and coins, re-solves each time and
keeps changes that raise the score, with hard rules: all coins, inventory = exactly the
solution's pieces, 1–2 solutions, nothing blocking tunnel openings, switch exits or gates,
the level's main mechanic must be needed. The optimiser scripts were temporary; rebuild
them from this description and `tools/difficulty.js` if needed.

## Rules (unchanged)
- No dependencies, static site only. UI text Swedish, code English.
- All levels must pass `node tools/verify-levels.js` before commit.
