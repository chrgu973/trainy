// Human-like tester: rates how hard a level feels to a person, not to a brute-force search.
// tools/verify-levels.js stays the authority on solvability; this tool only rates difficulty.
//
// The simulated player builds along the train's path, greedily heading for the nearest
// uncollected coin (then the goal), looking only LOOKAHEAD cells ahead. It never backtracks.
// When a route fails it "presses Kör" and starts over with a plan that changes the choices it
// was least sure about (see play), up to MAX_ATTEMPTS times.
//
// Usage: node tools/human-tester.js [path/to/levels.js] [level numbers, e.g. 31,36]
const path = require('path');
const { solve } = require('./verify-levels.js');

const MAX_ATTEMPTS = 50;
const LOOKAHEAD = 3;
// First guess; tune by comparing with how hard levels feel when we play them ourselves.
const WEIGHTS = { attempt: 1, trap: 4, early: 5, odd: 3, pressure: 5 };

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DIRS = { N: 0, E: 1, S: 2, W: 3 };
const BRIDGE_MAX = { woodBridge: 3, steelBridge: 6 };
const FIXED = { '-': ['straight', 1], '|': ['straight', 0], '+': ['cross', 0],
  '1': ['curve', 0], '2': ['curve', 1], '3': ['curve', 2], '4': ['curve', 3] };

function conns(p) {
  if (p.type === 'straight' || BRIDGE_MAX[p.type]) return [[p.o, p.o + 2]];
  if (p.type === 'curve') return [[p.o, (p.o + 1) % 4]];
  return [[0, 2], [1, 3]];
}
function exitFor(p, entry) {
  for (const [a, b] of conns(p)) { if (a === entry) return b; if (b === entry) return a; }
  return -1;
}

// ---------- Level model ----------
function parse(L) {
  const H = L.map.length, W = L.map[0].length;
  const G = { L, W, H, cells: [], coins: [], portals: new Map(), switches: new Map(), cargo: new Map() };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = L.map[y][x];
    G.cells.push({ ch, fixed: FIXED[ch] ? { type: FIXED[ch][0], o: FIXED[ch][1] } : null });
    if (ch === 'A') G.start = [x, y];
    if (ch === 'B') G.goal = [x, y];
    if (ch === 'c') G.coins.push(y * W + x);
  }
  for (const [[ax, ay, as], [bx, by, bs]] of L.tunnels || []) {
    G.portals.set(ay * W + ax, { side: DIRS[as], to: [bx, by], outDir: DIRS[bs] });
    G.portals.set(by * W + bx, { side: DIRS[bs], to: [ax, ay], outDir: DIRS[as] });
  }
  (L.switches || []).forEach((s, k) => G.switches.set(s.at[1] * W + s.at[0], { k, stem: DIRS[s.stem], a: DIRS[s.a], b: DIRS[s.b] }));
  for (const c of L.cargo || []) G.cargo.set(c.at[1] * W + c.at[0], { ns: c.axis === 'NS', delta: c.kind === 'load' ? 1 : -1 });
  G.train = { wagons: 2, load: 0, ...(L.train || {}) };
  G.deliver = L.deliver || 0;
  G.gs = DIRS[L.goal];
  G.dist = new Map(); // target cell -> BFS distance map
  return G;
}

// Grid distance to a target, as a person would judge it: walk around rocks and trees,
// tunnels connect their two openings.
function distMap(G, target) {
  if (G.dist.has(target)) return G.dist.get(target);
  const d = new Array(G.cells.length).fill(Infinity);
  d[target] = 0;
  const q = [target];
  const passable = (i) => !'#TA'.includes(G.cells[i].ch);
  while (q.length) {
    const i = q.shift(), x = i % G.W, y = Math.floor(i / G.W);
    const next = [];
    for (let s = 0; s < 4; s++) {
      const nx = x + DX[s], ny = y + DY[s];
      if (nx >= 0 && ny >= 0 && nx < G.W && ny < G.H) next.push(ny * G.W + nx);
    }
    if (G.portals.has(i)) { const [tx, ty] = G.portals.get(i).to; next.push(ty * G.W + tx); }
    for (const j of next) if (d[j] === Infinity && passable(j)) { d[j] = d[i] + 1; q.push(j); }
  }
  G.dist.set(target, d);
  return d;
}

function initState(G, inv) {
  return { x: G.start[0], y: G.start[1], dir: DIRS[G.L.start], placed: new Map(), left: { ...inv },
    got: new Set(), sw: 0, load: G.train.load, pieces: 0, seen: new Set(), log: [], swap: true };
}
function clone(st) {
  return { ...st, placed: new Map(st.placed), left: { ...st.left }, got: new Set(st.got), seen: new Set(st.seen), log: [] };
}
const weight = (G, st) => 1 + G.train.wagons + st.load;

// Drive through everything that needs no decision. Returns
// { type: 'decide', i, entry } at an empty buildable cell, { type: 'win' } or { type: 'fail', reason }.
// onStep (optional) runs after every cell the train passes.
function advance(G, st, onStep = null) {
  for (let guard = 0; guard < 2000; guard++) {
    const nx = st.x + DX[st.dir], ny = st.y + DY[st.dir], entry = (st.dir + 2) % 4;
    if (nx < 0 || ny < 0 || nx >= G.W || ny >= G.H) return { type: 'fail', reason: 'offmap' };
    const i = ny * G.W + nx, c = G.cells[i];
    if (c.ch === 'B') {
      if (entry !== G.gs) return { type: 'fail', reason: 'wrongside' };
      if (st.got.size < G.coins.length || st.load < G.deliver) return { type: 'fail', reason: 'early' };
      return { type: 'win' };
    }
    const key = i * 4 + entry + ':' + st.sw + ':' + st.load;
    if (st.seen.has(key)) return { type: 'fail', reason: 'loop' };
    st.seen.add(key);
    const step = (x, y, dir, extra) => {
      if (c.ch === 'c') st.got.add(i);
      st.x = x; st.y = y; st.dir = dir; st.log.push({ i, entry, ...extra });
      if (onStep) onStep();
    };
    if (c.ch === 'O') {
      const p = G.portals.get(i);
      if (entry !== p.side) return { type: 'fail', reason: 'tunnelside' };
      step(p.to[0], p.to[1], p.outDir, { tunnel: true });
      continue;
    }
    if (c.ch === 'Y') {
      const s = G.switches.get(i);
      if (entry === s.stem) { const bit = 1 << s.k; const ex = (st.sw & bit) ? s.b : s.a; st.sw ^= bit; step(nx, ny, ex, { switchStem: s.k }); }
      else if (entry === s.a || entry === s.b) step(nx, ny, s.stem, {});
      else return { type: 'fail', reason: 'mismatch' };
      continue;
    }
    if (c.ch === 'L') {
      const cg = G.cargo.get(i);
      if ((entry % 2 === 0) !== cg.ns) return { type: 'fail', reason: 'mismatch' };
      const before = st.load;
      st.load = Math.max(0, Math.min(G.train.wagons, st.load + cg.delta));
      step(nx, ny, (entry + 2) % 4, { cargo: st.load !== before });
      continue;
    }
    const p = c.fixed || st.placed.get(i);
    // A person lays a straight first and, when the track later has to cross it, swaps that
    // piece for a crossing (if one is left).
    if (p && !c.fixed && p.type === 'straight' && exitFor(p, entry) < 0 && st.left.cross > 0 && st.swap) {
      st.placed.set(i, { type: 'cross', o: 0 });
      st.left.cross--; st.left.straight++;
      st.seen.delete(key);
      continue;
    }
    if (p) {
      if (BRIDGE_MAX[p.type] && weight(G, st) > BRIDGE_MAX[p.type]) return { type: 'fail', reason: 'bridge' };
      const ex = exitFor(p, entry);
      if (ex < 0) return { type: 'fail', reason: 'mismatch' };
      step(nx, ny, ex, {});
      continue;
    }
    if (!'.c~'.includes(c.ch)) return { type: 'fail', reason: 'obstacle' };
    return { type: 'decide', i, entry };
  }
  return { type: 'fail', reason: 'loop' };
}

// Pieces a person would consider here, in the order they would try them: straight on first,
// then turns. Crossings are not laid on empty ground; they replace a straight when the track
// comes back across it (see advance). Players respect bridge signs.
function options(G, st, i, entry) {
  const so = entry % 2 === 0 ? 0 : 1, ahead = (entry + 2) % 4;
  const out = [];
  if (G.cells[i].ch === '~') {
    for (const b of ['woodBridge', 'steelBridge']) {
      if (st.left[b] > 0 && weight(G, st) <= BRIDGE_MAX[b]) { out.push([b, so, ahead]); break; } // cheapest bridge that holds
    }
    return out;
  }
  if (st.left.straight > 0) out.push(['straight', so, ahead]);
  if (st.left.curve > 0) for (const ex of [(entry + 1) % 4, (entry + 3) % 4]) out.push(['curve', ((ex + 1) % 4 === entry) ? ex : entry, ex]);
  return out;
}

function place(G, st, i, opt) {
  const [type, o, ex] = opt;
  st.placed.set(i, { type, o });
  st.left[type]--;
  st.pieces++;
  if (G.cells[i].ch === 'c') st.got.add(i);
  st.x = i % G.W; st.y = Math.floor(i / G.W); st.dir = ex;
  st.log.push({ i, placed: true });
}

// What the player is aiming for right now: coins not yet taken, load stations while crates
// are missing for the goal, unload stations while the train is too heavy for the bridges left,
// and the goal when nothing else is left. Returns { open: objectives left, cells: targets }.
function objectives(G, st) {
  const cells = G.coins.filter((c) => !st.got.has(c));
  let open = cells.length;
  const stations = (delta) => [...G.cargo].filter(([, c]) => c.delta === delta).map(([i]) => i);
  if (st.load < G.deliver) { open += G.deliver - st.load; cells.push(...stations(1)); }
  const bridges = Object.keys(BRIDGE_MAX).filter((b) => st.left[b] > 0);
  if (bridges.length && weight(G, st) > Math.max(...bridges.map((b) => BRIDGE_MAX[b])) && stations(-1).length) {
    open += 1; cells.push(...stations(-1));
  }
  if (!cells.length) cells.push(G.goal[1] * G.W + G.goal[0]);
  return { open, cells };
}

// How far from what the player is aiming for (lower is better)
function progress(G, st) {
  const nx = st.x + DX[st.dir], ny = st.y + DY[st.dir];
  if (nx < 0 || ny < 0 || nx >= G.W || ny >= G.H) return 1e6;
  const head = ny * G.W + nx;
  const { open, cells } = objectives(G, st);
  const d = Math.min(...cells.map((c) => distMap(G, c)[head]));
  return open * 100 + (d === Infinity ? 99 : d);
}

function look(G, st, depth) {
  const r = advance(G, st);
  if (r.type === 'win') return -1e6;
  if (r.type === 'fail') return 1e6;
  const here = progress(G, st);
  if (depth === 0) return here;
  let best = 1e6;
  for (const opt of options(G, st, r.i, r.entry)) {
    const s2 = clone(st);
    place(G, s2, r.i, opt);
    best = Math.min(best, look(G, s2, depth - 1));
  }
  return Math.min(here, best);
}

// ---------- The simulated player ----------
// First run: every choice is the one that looks best. After a failed run the player tries plans
// that change one earlier choice, starting with the choice they were least sure about (the
// smallest gap between the best and second-best piece), then plans with two changes, and so on.
// Plans are tried in order of how much doubt they take in total, so "attempts" measures how
// far the solution is from the player's gut feeling.
const MAX_DOUBT = 1000; // a choice whose alternative crashes within the lookahead counts as certain

function runPlan(G, inv, plan) {
  const st = initState(G, inv);
  const decisions = [];
  for (;;) {
    const r = advance(G, st);
    if (r.type !== 'decide') return { result: r, decisions, pieces: st.pieces };
    const scored = options(G, st, r.i, r.entry).map((opt) => {
      const s2 = clone(st);
      place(G, s2, r.i, opt);
      return { opt, sc: look(G, s2, LOOKAHEAD - 1) };
    });
    if (!scored.length) return { result: { type: 'fail', reason: 'stuck' }, decisions, pieces: st.pieces };
    scored.sort((a, b) => a.sc - b.sc); // stable: straight before turns on ties
    const n = decisions.length;
    const rank = plan.get(n) || 0;
    if (rank >= scored.length) return { invalid: true };
    decisions.push({ doubts: scored.map((x) => Math.min(MAX_DOUBT, x.sc - scored[0].sc)) });
    place(G, st, r.i, scored[rank].opt);
  }
}

function play(G, inv) {
  const queue = [{ plan: new Map(), cost: 0, last: -1 }];
  const deadEnds = [];   // pieces placed before each failed run
  let attempts = 0;
  while (queue.length && attempts < MAX_ATTEMPTS) {
    queue.sort((a, b) => a.cost - b.cost);
    const { plan, cost, last } = queue.shift();
    const run = runPlan(G, inv, plan);
    if (run.invalid) continue;
    attempts++;
    if (run.result.type === 'win') {
      const changed = [...plan.keys()];
      return { attempts, deadEnds, solved: true, earliestRethink: changed.length ? Math.min(...changed) : Infinity };
    }
    deadEnds.push(run.pieces);
    // next plans: also change one later choice of this run
    run.decisions.forEach((d, n) => {
      if (n <= last) return;
      for (let rank = 1; rank < d.doubts.length; rank++) {
        const next = new Map(plan);
        next.set(n, rank);
        queue.push({ plan: next, cost: cost + d.doubts[rank], last: n });
      }
    });
  }
  return { attempts: MAX_ATTEMPTS, deadEnds, solved: false, earliestRethink: Infinity };
}

// Counter-intuitive moves in the real (solver) solution: replay it and count steps that go
// away from the target, cells the train passes twice, repeated switch passes, load changes
// and tunnel trips.
function oddMoves(G, placed) {
  const st = { ...initState(G, {}), swap: false };
  for (const [i, type, o] of placed) st.placed.set(i, { type, o });
  let prev = progress(G, st), awaySteps = 0;
  advance(G, st, () => {
    const now = progress(G, st);
    if (now > prev && prev < 1e5) awaySteps++;
    prev = now;
  });
  const visits = new Map();
  for (const e of st.log) visits.set(e.i, (visits.get(e.i) || 0) + 1);
  const selfCross = [...visits.values()].filter((v) => v > 1).length;
  const stem = new Map();
  for (const e of st.log) if (e.switchStem !== undefined) stem.set(e.switchStem, (stem.get(e.switchStem) || 0) + 1);
  const switchRepeats = [...stem.values()].reduce((n, v) => n + v - 1, 0);
  const cargo = st.log.filter((e) => e.cargo).length;
  const tunnels = st.log.filter((e) => e.tunnel).length;
  return { awaySteps, selfCross, switchRepeats, cargo, tunnels };
}

function rate(L) {
  const G = parse(L);
  const real = solve(L, L.inv);
  if (!real.best || real.maxCoins !== real.coinCount) return { error: 'not solvable with all coins' };
  const human = play(G, L.inv);
  const odd = oddMoves(G, real.best.placed);
  // Piece pressure: with a few extra pieces, does the best solution change?
  const extra = { ...L.inv, straight: (L.inv.straight || 0) + 3, curve: (L.inv.curve || 0) + 3 };
  if (L.inv.cross) extra.cross = L.inv.cross + 1;
  const loose = solve(L, extra, 5e6);
  const pressure = loose.best && loose.nodes <= 5e6 && (loose.best.used < real.best.used ||
    JSON.stringify(sortObj(loose.best.counts)) !== JSON.stringify(sortObj(real.best.counts))) ? 1 : 0;
  // Traps: failed runs that got at least halfway (measured against the real solution, so big
  // maps do not count more); a rethink among the first 3 choices is a trap near the start.
  const solLen = real.best.used;
  const trap = human.deadEnds.map((len) => Math.min(1, len / solLen)).filter((f) => f >= 0.5).reduce((n, f) => n + f, 0);
  const earlyTrap = human.solved && human.earliestRethink <= 2 ? 1 : 0; // the intuitive first moves are wrong
  const oddCount = odd.awaySteps + 2 * odd.selfCross + 2 * odd.switchRepeats + odd.cargo + odd.tunnels;
  const score = WEIGHTS.attempt * human.attempts + WEIGHTS.trap * trap + WEIGHTS.early * earlyTrap +
    WEIGHTS.odd * oddCount + WEIGHTS.pressure * pressure;
  return { human, odd, oddCount, pressure, trap, earlyTrap, score: Math.round(score) };
}
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort());

if (require.main === module) {
  const LEVELS = require(path.resolve(process.argv[2] || 'js/levels.js'));
  const ONLY = process.argv[3] ? process.argv[3].split(',').map(Number) : null;
  LEVELS.forEach((L, k) => {
    if (ONLY && !ONLY.includes(k + 1)) return;
    const r = rate(L);
    if (r.error) { console.log(`${k + 1}. ${L.name}: ${r.error}`); return; }
    const h = r.human;
    const tries = h.solved ? `${h.attempts} attempt${h.attempts > 1 ? 's' : ''}` : 'gave up';
    const o = r.odd;
    console.log(`${String(k + 1).padStart(2)}. ${L.name.padEnd(18)} score ${String(r.score).padStart(4)}${h.solved && h.attempts === 1 ? '  EASY' : ''}` +
      ` | ${tries}, traps ${r.trap.toFixed(1)}${r.earlyTrap ? ' (one near the start)' : ''}` +
      ` | odd moves: away ${o.awaySteps}, own track ${o.selfCross}, switch ${o.switchRepeats}, cargo ${o.cargo}, tunnel ${o.tunnels}` +
      ` | piece pressure ${r.pressure ? 'yes' : 'no'}`);
  });
}

module.exports = { rate };
