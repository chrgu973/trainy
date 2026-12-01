# Next features

Agreed scope for the next version. Build in this order: 1 → 2 → 3.
Hints (buy with coins) are NOT decided – do not build.

## 1. Bridges, train weight, loading/unloading

**Bridges**
- New piece type `bridge` (straight, 1 cell). Water accepts only bridges; ordinary straight track is no longer allowed on water.
- Two kinds, each with its own count in `inv`: `woodBridge` (max weight 3) and `steelBridge` (max weight 6).
- Each bridge shows its max weight on a small sign.
- Migrate existing water levels (4, 8, 12, 18) to bridges. They must still pass the verifier.

**Train weight**
- Each level defines the train: `train: { wagons: 2, load: 0 }`.
- Weight = 1 (loco) + number of wagons + load. Load can never exceed the number of wagons.
- Weight is always visible on the train (badge or crates on the wagons).
- If the train enters a bridge heavier than its max, the bridge collapses: new crash reason with a clear Swedish message and a splash animation.

**Loading / unloading**
- New fixed cells: load station (`load +1`) and unload station (`load -1`), passed straight through. Configured in the level like switches, with position and direction.
- Loading when all wagons are full, or unloading when empty, does nothing.
- This makes route order matter, e.g. cross the wooden bridge before loading.

**Verifier**
- Track load as part of the solver state (same idea as switch state).
- Report for new levels whether they can be solved without load changes (they should not be, where loading is the point).

**Levels**
- 10–12 new levels: first bridges/weight only, then loading/unloading, then combined with tunnels and switches.
- Each new mechanic gets an intro level with a tip.

## 2. Star gates
- Some levels (start of each new group) require a minimum total of stars. Stars = best result per level, never spent.
- Gate rule: a level is unlocked when the previous level is completed AND the star requirement is met.
- Requirement must be at most 75 % of the stars available before that level. The verifier checks this.
- Level select shows the requirement on locked levels (e.g. "⭐ 30").

## 3. Coins and shop (cosmetic only)
- Coins earned = sum of best coins per level (replaying never gives the same coins twice). Balance = earned − spent.
- Coins buy only cosmetics: locomotive colours, wagon colours, smoke colour, themes (e.g. winter). Nothing that changes how a level is solved.
- Shop screen reachable from level select. Bought items are kept and can be switched freely.
- Save data is migrated so existing players keep their stars.

## Rules (unchanged)
- No dependencies, static site only. UI text Swedish, code English.
- All levels must pass `node tools/verify-levels.js` before commit.
