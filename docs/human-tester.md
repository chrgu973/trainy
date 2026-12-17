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
   the next target, looking a few pieces ahead: 5 on boards up to 30 cells, 4 up to 48,
   otherwise 3 (a person sees a small board all at once). No full backtracking.
   Targets: the nearest uncollected coin; load stations while crates are missing
   for the goal; unload stations while the train is too heavy for the bridges left;
   the goal when nothing else is left.
   **It reads the rules shown on the board.** A plan that makes the train too heavy for
   every bridge it can still use, while a target lies across water, counts as hopeless
   (unless an unload station can still be reached over land). A trap that the bridge
   signs and the weight on the train make obvious is not a trap for a person.
   It also sees closed gates: they count as walls, and the lever of a closed gate is a
   target (a person who sees a closed gate and a lever in the same colour pulls the lever).
2. **Restarts, not backtracking.** When a route fails it "presses Kör" and starts
   over, up to 50 attempts.
3. **Output per level:**
   - attempts needed (or "gave up")
   - traps: failed routes that got at least halfway, measured against the length
     of the real solution so big maps do not count more; plus whether the solution
     needs a different choice among the first 3 ("a trap near the start")
   - counter-intuitive moves in the real solution (hidden complexity, which a person
     cannot read off the board):
     - **away**: steps that go away from what the player is aiming for
     - **crossing**: cells passed twice; the first pass must leave room for the second
     - **switch**: switch passes after the first; the arrow only shows the next pass,
       the rest must be counted ahead
     - **entry**: the goal must be entered from another side than the one facing the
       train's natural approach, so a turn or loop has to be planned well before it
     - **coin order**: coins taken in another order than nearest first
     - **locked**: grey track entered from its far end, or reachable grey track that the
       solution never uses (it looks like a shortcut but is not)
     - **cargo** (load changes) and **tunnel** trips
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
- After the first full comparison with a player (see below), the best guide to difficulty
  is log(blind steps) + pieces in the solution + decoys. Visible rules (weight, gates,
  switches) do not make a level hard on their own; long routes and decoys do.

## Calibration against real play
Every time a level is played by a person, write down how it felt and compare with the
tester. Adjust the tester (not the person) when they disagree.

| Date | Level | Tester before | Person | Change | Tester after |
|---|---|---|---|---|---|
| 2026-12-02 | Lilla fällan (6×5, 10 pieces, 1 solution) | 163, 39 attempts | super easy, straightforward | rule awareness (bridge signs + train weight), lookahead by board size | 7, first attempt |
| 2026-12-02 | Knuten (7×5, switch + crossing) | 80, 8 attempts | easy | (open) | |
| 2026-12-02 | Bommen (7×5, gate + crossing) | 155, 43 attempts | easy, a little easier than Knuten | (open) | |
| 2026-12-02 | Långa vägen, Superexpressen | 140 / gave up | the hardest two; took a while to figure out | (open) | |

What this taught us:
- **Rules shown on the board are not traps.** The bridge sign (3), the weight on the
  train (3) and the load station (+1) make it obvious that the bridges come before
  loading. The tester only learned that by crashing.
- **The tip did not matter.** The level would have been just as easy without it.
- **Small boards are usually easier, but not always.** That is why the tester gets more
  lookahead on small boards instead of a fixed "small = easy" rule: a small board can
  still rate hard when its trap is really hidden.

### First full comparison (2026-12-02, one adult player, all 38 levels)
Player's ratings 1–5: 1:1, 2:1, 3:1, 4:1, 5:1, 6:1, 7:1, 8:2, 9:1, 10:1, 11:2, 12:3, 13:1,
14:1, 15:1, 16:1, 17:2, 18:1, 19:1, 20:1, 21:1, 22:1, 23:1, 24:2, 25:1, 26:1, 27:3, 28:1,
29:1, 30:2, 31:2, 32:1, 33:2, 34:2, 35:4, 36:2, 37:4, 38:3.

Rank correlation with the player (1 = same order):

| Measure | Correlation |
|---|---|
| log(blind steps) + pieces in the solution | 0.67 |
| blind steps | 0.66 |
| pieces in the solution | 0.64 |
| tester attempts | 0.54 |
| tester score | 0.53 |
| map size | 0.52 |
| number of mechanics | 0.30 |
| hidden complexity (crossing, switch, entry, coin order, locked) | 0.21 |

Conclusions:
- For this player the tester's main idea does not hold: switches, crossings, gates and
  weight are rules that are understood at once (the whole Expert group rated 1).
- What takes time is long routes with many pieces and many possible paths: the five
  hardest (Superexpressen, Tunnelmästaren, Långa vägen, Stora leveransen, Tunnelfrakt)
  have the most blind steps and pieces.
- log(blind) + pieces, spread over 1–5 like the player's ratings, matches 28 of 38
  exactly and 36 of 38 within one step (misses: Tunnelfrakt 3 vs 1, Två floder 1 vs 3).
- The tester's "EASY" flag is still useful: every level it flags easy was rated 1,
  except Slalom (2, "more like 1.5": a little longer with many curves, so some pieces go
  wrong the first time, but they are easy to adjust).
- Idea from that: what makes a mistake cheap or expensive may matter more than how many
  mistakes there are. A wrong curve that is fixed on the spot (Slalom) feels easy; a wrong
  choice that forces the whole route to be rebuilt feels hard. A future measure could count
  how many pieces have to change to turn a typical wrong attempt into the solution.
- **Decoys make levels hard.** Superexpressen and Tunnelmästaren are hard partly because
  one of their two tunnel pairs is not used: players assume everything on the board has a
  purpose, so several whole solutions are tried before an element is left unused. They are
  the only two levels with a decoy, and the player's only two 4s. Adding decoys (unused
  tunnel pairs, switches, load stations, gates; category "decoy") to log(blind) + pieces
  raises exact matches from 28 to 30 of 38. Use decoys on purpose when designing hard levels.
- Open question: children (the target group, 8–12) may find the mechanics harder.

### Labyrinten (2026-12-02): an attempt at difficulty 5
Designed for the highest log(blind) + pieces + decoys score (11.5; the player's 4s score
9.1–10.2): 29 pieces, about 2.3 million blind steps, a crossing, three tunnel pairs of which
the solution uses none. Player: **3–4** (and easy in practice, because the player had been
told beforehand that all tunnels were decoys; never reveal tricks before a playtest).
- A decoy only works if it looks usable. One tunnel's opening sat in a closed pocket
  (a tree and a rock), so it was obviously useless. The decoy measure now only counts
  decoys whose openings can be reached from the rest of the board (Labyrinten: 2, not 3).
- Opening that pocket is not a fix: the tunnel then becomes part of a shorter solution.
- The score overshot: 11.5 predicted more than the player's 4s, but the level got 3–4.
  One data point; more decoys may stop working once a player suspects them.

### Nystanet (2026-12-02): second attempt, with several crossings
9×7 with tunnels, 27 pieces (3 crossings), one solution, about 950,000 blind steps,
one plausible decoy tunnel; the route crosses itself three times. Measure without a
crossing bonus: 9.5 (around the player's 4s). Player: **3–3.5**.
- **Obvious bottlenecks give the plan away.** One tunnel was clearly the only way to the
  goal, so it was no decision: it gave the skeleton of the route at once, and the rest was
  "quite straightforward". The solver does not reason like that, so blind steps count
  possibilities a person rules out at a glance. Both difficulty-5 attempts were rated
  lower than the measure predicted for this reason.
- Three crossings made it "a little bit tricky": they add something, but not much.
- Idea for a better measure: give the solver the deductions a person makes first (cells
  and elements every route must use, because they are the only connection to the goal or
  to a coin) and count blind steps on what is left.
- Idea for design: avoid a single obvious way into the goal or to a coin; keep several
  plausible routes open until late, so the wrong choice is only discovered far along.

### Tried: blind steps with person-like deductions (2026-12-02)
The blind solver was given a person's view of the board: a route that walls off a coin it
still needs, the goal, or the only way to them is abandoned at once. (On switch levels this
cannot be used: the train may drive its own track again through the merge.)
Compared with all 40 ratings (Slalom 1.5, Labyrinten 3.5, Nystanet 3.25):

| Measure | Correlation | Exact | Within one |
|---|---|---|---|
| log blind | 0.72 | 25 | 39 |
| log blind with deductions | 0.67 | 24 | 38 |
| log blind + pieces + 0.5 decoys | **0.73** | **30** | 38 |
| log blind with deductions + pieces + 0.5 decoys | 0.72 | 30 | 38 |

- It does not predict better, so **log blind + pieces + decoys stays the measure**.
- It explains Nystanet (951,128 blind steps, only 21,693 with deductions) but not much else.
- It is useful as a **design filter**: how much a level loses to the deductions shows whether
  it has an obvious skeleton. Nystanet lost 44×, Labyrinten less than 2×. A real 5 should
  stay hard after the obvious deductions.
- Most ratings are 1s from one player, so around 0.7 may be close to what this data can
  separate.

### Ödemarken (2026-12-02): third attempt, no obvious skeleton
Designed for the best measure with an extra rule: with the person-like deductions the
level must keep at least a third of its blind steps. Result: 9×7 with tunnels, 31 pieces,
one solution, score 11.2 (blind 317,787, 2 decoys), keeps 36 % after deductions.
Player (2026-12-08): **3.5**, "quite tricky". Like Labyrinten (11.5, 3–4): scores above
about 11 have so far given 3.5, not 5. Three optimiser rounds all stopped at about 11.5: the measure has never seen a 5, so a real 5 probably needs something it
does not capture yet (best guess: mistake cost, see the Slalom note above).

### Two trains (2026-12-07): ratings from the same player
| Level | Score | Rating | Note |
|---|---|---|---|
| 37 Mötet | 4.37 | 1 | had only one coin, so at most 2 stars |
| 37 Mötet (2 coins) | 5.47 | 2 | 2026-12-08: "maybe a 2", but the player had already seen the one-coin version |
| 38 Enkelspåret | 6.08 | 3 | fits the scale (score 4–8 = 3) |
| 39 Vem först? | 6.15 | **4** | the scale would say 3; earlier 4s scored 9–10 |
| 41 Ökenfrakt | 10.49 | **2.5** | 12×9, tunnels, crossings, both bridges, cargo for both trains. "Looked hard at a glance", but the red train obviously needs both load stations, and after that there was only one way |
| Rusningstid (57) | 7.30 | **5** | 2026-12-09, three trains on one shared track; the first 5: "the longest I have tried to figure one out" |
| 42 Tidtabellen | 5.79 | **2.5** | 2026-12-09, three trains, green drives the shared track the other way. "Much easier": green had only one route, which set the order |
| Snabbtåget (56) | 6.27 | **5** | 2026-12-09, two trains, the blue one is an express. "A 5 for sure" once solved; on the way a 4-coin route where the express caught up with the red train and crashed |
| Rött ljus (55) | 6.15 | **4** | 2026-12-09, three trains and the new signal piece (a train stops on it for a while); "fun" |
| Centralen (51) | 4.70 | **2** | 2026-12-09 test level, two trains, express, 2 signals, a crossing; the easiest of the four |
| Bangården (53) | 4.76 | **4** | 2026-12-09 test level, two trains, express, 2 signals. The scale would say 2–3 |
| Egen växel (54) | 6.48 | **4** | 2026-12-09 test level, introduces the switch the player places |
| Sidospåret (52) | 5.76 | **3** | 2026-12-09 test level, express and a signal on a passing loop; 5 before solving, then "wasn't that hard" once the order of the trains was read right. Fits the scale |
| 40 Turordning | 8.68 | **3.5** | "really fun"; the player felt a little lucky to find the solution quickly. The scale would say 3 |

### Zebras and late departure (2026-12-10): ratings from the same player
| Level | Score | Rating | Note |
|---|---|---|---|
| Zebrastigen (29) | 4.95 | 2 | the zebra intro; "quite easy" |
| Sen avgång (30) | 4.92 | 2.5 | delay 3 and four zebras; "a little bit harder" |
| Klockan (31) | 5.75 | **3** | delay 4, 3 coins; "fun", straightforward once found |
| Flocken (test) | 5.55 | dropped | "didn't do much" |
| Långa stigen (test) | 6.17 | dropped | only two ways into the goal station (curve from above or below), and the first coin above or below the station matches them: two options, one obvious, solved on the first try. The measure overrated it |

The measure underrates Vem först?. Blind steps, pieces and decoys do not see the reasoning
it asks for: which train reaches the shared switch first (the switch sends them to different
stations in turn), and making the right one slower. Reasoning about timing and order between
two trains looks like a better way towards a 5 than a bigger search. Turordning (order set by
gates that the other train opens) points the same way: 3.5 and "really fun", against a
score that predicts 3.

Ökenfrakt (10.49, rated 2.5) is the opposite case and the biggest miss so far. A big board
with every mechanic looked hard, but one deduction (the red train must pass both load
stations) gave the skeleton, and the board, narrowed with rocks so the solver could finish
it, left only one way to do it. The trains never come near each other, so there is no
order or timing to reason about. Blind steps count possibilities a person rules out at a
glance (as with Nystanet), and size and number of mechanics do not make a level hard.

### Rating drift (noted by the player, 2026-12-08)
The player is learning to see patterns faster, so ratings may be lower now than at the start
for the same difficulty. Read the ratings in time order: a 3.5 now may be worth more than a
3.5 from 2026-12-02, and the calibration of `tools/difficulty.js` (made on the early ratings)
may drift. Children in the target group start without this experience, so they would likely
rate the same levels higher.

### Hills (2026-12-08): ratings from the same player
| Level | Score | Rating | Note |
|---|---|---|---|
| 34 Uppför backen | 3.95 | 1 | easy |
| 35 Över höglandet | 5.94 | 1.5 | easy |
| 36 Bergsfrakt | 7.43 | 3 | "a little bit tricky and fun" |

The measure overrates the first two (it would say 3): the climb limit is a visible rule that
is understood at once, like weight and gates before. Bergsfrakt (climb limit plus loading,
where the order of loading and climbing matters) fits the scale.

### Tool
The calibrated measure is in `tools/difficulty.js` (median of 15 random-order solver runs
for blind steps, pieces and plausible decoys from the solution). Use it, not the tester's
score, to order levels and to judge new ones.
  A round of ratings from a child would show whether the tester's idea holds for them.

## Current results (selection)
| Level | Blind steps | Tester |
|---|---|---|
| Skogen (open forest) | 1,250 | 1 (easy) |
| Lilla fällan (6×5) | 185 | 7 (easy) |
| Smala stället (9×6, 22 pieces) | 37,556 | 15 (5 attempts) |
| Växeln (small, switch) | 204 | 56 (6 attempts) |
| Långa vägen | 230,247 | 140 (27 attempts) |
| Knuten (7×5, switch + crossing, 1 solution) | 384 | 80 (8 attempts) |
| Bommen (7×5, gate + crossing, 1 solution) | 306 | 155 (43 attempts) |

Knuten and Bommen were designed with the tester (small map, few solutions, a trap near
the start, hidden complexity) and are waiting to be played: add the result to the
calibration table.

## Limitations
- Beyond 50 attempts the tester gives up, so it cannot rank the hardest levels
  (the Mästare group and several expert and freight levels) against each other.
- It models searching with a gut feeling, not insight: a child who understands a
  switch or the weight rule may find a level easier than the score suggests.

## Out of scope
No player statistics or telemetry.

### Water towers (2026-12-10): ratings from the same player
| Level | Score | Rating | Note |
|---|---|---|---|
| Vattentornet (test) | 4.44 | 1.5 | the intro, easy |
| Oasen (test) | 5.41 | 1.5 | dropped: too like Vattentornet |
| Torkan (test) | 5.88 | **3** | water 6, "a little bit harder" |
| Tre torn (test) | 6.19 | **3.5** | three towers, four coins; the best of the round |
| Hettan (test) | 5.97 | 2 | played last, after "getting the hang of it" |

### Vinterfjället, second round (2026-12-10): ratings from the same player
| Level | Score | Rating | Note |
|---|---|---|---|
| Snöbacken (test) | 7.55 | dropped | the bottom plateau could not be used: its second ramp led to a dead end |
| Tre toppar (39) | 7.79 | 2 | kept after the player's own edit: one load station removed, one turned (same single solution, score 7.86) |
| Fjällstationen (test) | 8.70 | 1.5 | dropped, easy |
| Toppturen (test) | 9.06 | 1.5 | dropped, easy |

The measure overrates these random hill boards badly (8.7–9.1 rated 1.5): unused ramps and
load stations count as decoys and blind steps, but the player sees at once which plateaus
matter. Bergsfrakt (7.43, rated 3) is still the best winter level.

### Vinterfjället, third round (2026-12-11): Bergsfrakt style
Toppstugan (5.85), Snöskredet (7.45), Åsen (7.81), Fjällbyn (7.98), Glaciären (8.49): all
"very easy", all dropped. Whether to unload before a ramp is easy to work out; climbing plus
cargo alone does not make a hard level.

### Vinterfjället, fourth round (2026-12-11): two trains on a hill
| Level | Score | Rating | Note |
|---|---|---|---|
| Backkrönet (41) | 4.83 | 3 | "fun"; fixed network, the player builds only the red route; the scale would say 2 |
| Fjälltåget (42) | 6.76 | 3 | "fun"; the same kind of network, blue leaves late |

### Stops and coupling (2026-12-13): ratings from the same player
| Level | Score | Rating | Note |
|---|---|---|---|
| Rundturen (61) | 7.15 | 3 | stops only; "fun" |
| Hållplatsen (62) | 7.06 | 3.5 | stops only; "a little bit difficult" |
| Vagnhämtning (63) | 7.26 | 3 | two wagons coupled; "fun" |
| Vagnbytet (64) | 6.94 | 2 | wagons left, then others coupled; played last, "more straightforward" |

The human tester does not rate stop levels; the scores are from tools/difficulty.js.

### Vulkanen, stone bridges (2026-12-14): ratings from the same player
| Level | Score | Rating | Note |
|---|---|---|---|
| Stenbron (72) | 4.92 | 3.5 | "tricked" at first by the switch into sending red over the short bridge; kept |
| Lavafloden (test) | 5.35 | 1.5 | the two narrow places told where the two bridges go; dropped |
| Två floder (test) | 5.71 | 1.5 | "really easy", no twist; dropped |
| Heta spåret (73) | 5.76 | 3 | "a little bit trickier", but the same style as Stenbron, solved fast; kept |
| Lavasjön (test) | 6.41 | 1 | three trains, each straight to its goal, no interaction; dropped |
| Tre strömmar (test) | 6.51 | 1 | same: no question which train takes which fixed track, delays meaningless; dropped |
| Lavaön (74) | 10.22 | 2.5 | an unused fixed corridor made it a little harder; kept |
| Glödbanan (test) | 7.22 | 1.5 | two bridges = the obvious corridor gaps; the split arrow showed the order; dropped |
| Askdalen (72) | 10.03 | 2 | "not much harder"; kept as the first Vulkanen level |
| Trekorset (76) | 7.82 | 2 | fun, solved very quickly; kept |
| Lavaflätan (78) | 7.97 | 3.5 | "several ways seem possible but many have a flaw"; kept |
| Askmötet (79) | 8.18 | 4.5 | head-on: red and blue start in opposite corners; "hard", "fun"; kept |
| Glödtrappan (80) | 8.28 | 4.5 | "really hard"; solved later with "a more analytic approach" (thought the solution had already been tried); kept |
| Smältsjön (77) | 8.32 | 3.5 | "a little bit easier"; kept |
| Mötesplatsen (test) | 8.62 | 3 | played last; "even a little bit easier", more tracks; dropped (too similar to the others) |

The human tester skips water levels; the scores are from tools/difficulty.js. The score did not
predict the ratings here: what mattered was whether the board misleads (Stenbron's switch) or
shows the answer (few bridges and obvious narrow places).
