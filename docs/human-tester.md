# Human-like tester

## Problem
"Blind steps" from the solver measures how hard a level is for a brute-force
search, not for a person. It mostly grows with open space, so large open maps
rate as hard while players find them merely long. Small, tricky maps rate as easy.

## Keep the solver
`tools/verify-levels.js` stays the authority on solvability: every level must be
solvable with all coins using exactly its pieces. The tester only rates difficulty.

## The tester: tools/human-tester.js
A second solver that plays like a person instead of trying everything:

1. **Greedy with short lookahead.** At each step it prefers moves that get closer to
   the next target, looking at most 3 cells ahead. No full backtracking.
   Targets: the nearest uncollected coin; load stations while crates are missing
   for the goal; unload stations while the train is too heavy for the bridges left;
   the goal when nothing else is left.
2. **Restarts, not backtracking.** When a route fails it "presses Kör" and starts
   over, up to 50 attempts.
3. **Output per level:**
   - attempts needed (or "gave up")
   - traps: failed routes that got at least halfway, measured against the length
     of the real solution so big maps do not count more; plus whether the solution
     needs a different choice among the first 3 ("a trap near the start")
   - counter-intuitive moves in the real solution: steps away from the target,
     crossing own track, repeated switch passes, load/unload changes, tunnel trips
   - piece pressure: does the best solution change with a few extra pieces?
     (if yes, the inventory is what makes the puzzle)
4. **Difficulty score** = weighted sum of the above. Weights are a first guess
   (`WEIGHTS` at the top of the file); tune them by comparing with how hard levels
   feel when we play them ourselves.

Run it with `node tools/human-tester.js [js/levels.js] [level numbers, e.g. 26,31]`.

## How the player rethinks (differs from the first proposal)
The first version blamed the most recent choice after every failure. That only
explored the end of the route and gave up on almost every level, also easy ones.
The tester now works like this instead:

- The first attempt follows the gut feeling: every choice is the one that looks best.
- After a failure it tries plans that change one choice, starting with the choice it
  was least sure about (smallest gap between the best and second-best piece), then
  plans with two changes, and so on, ordered by how much doubt they take in total.
  "Attempts" therefore measures how far the solution is from the player's gut feeling.
- Crossings are not laid on empty ground. Like a person, the player lays a straight
  and swaps it for a crossing when its own track later comes back across it.

## Use
- Levels the tester solves on the first attempt are flagged "EASY", whatever their size.
- When designing hard levels, aim for: at least one trap near the start, at least
  one counter-intuitive move, small map, few solutions.

## First results
| Level | Blind steps | Tester |
|---|---|---|
| Smala stället (9×6, 22 pieces) | 37,556 | 15 (5 attempts) |
| Skogen (open forest) | 1,250 | 1 (easy) |
| Växeln (small, switch) | 204 | 206 (45 attempts) |
| Lilla fällan (6×5, 10 pieces, 1 solution) | 185 | 163 (39 attempts, trap near the start) |

Lilla fällan was designed by optimising for the tester's score and confirms the idea:
a tiny map that blind search finds easy but a greedy player keeps getting wrong
(loading first makes the train too heavy for the wooden bridges).

## Limitations
- Beyond 50 attempts the tester gives up, so it cannot rank the hardest levels
  (the Mästare group, Långa vägen, several expert levels) against each other.
- It models searching with a gut feeling, not insight: a child who understands a
  switch or the weight rule may find a level easier than the score suggests.

## Out of scope
No player statistics or telemetry.
