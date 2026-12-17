// Level generator: random boards, solved by the verifier's solver, filtered by what playtesting
// has shown makes a good level, verified, and written as test levels.
// Usage: node tools/generate-levels.js [options]
//   --layouts head,same        board layouts to mix (see LAYOUTS below; default: head,same)
//   --minutes 10               time for the search phase (all workers together)
//   --workers 14               parallel worker processes (default: CPU cores - 2)
//   --pick 4                   how many candidates to write
//   --seed 1                   base random seed (each worker and map gets its own)
//   --lim 2e7                  solver node limit per board; boards that hit it are skipped
//   --out js/testlevels.js     where the picked candidates go (overwritten)
//   --report <file>            solutions and coin choices (spoilers!) default: os temp dir
// The terminal output has no solutions, so it is safe to show to the player.
//
// How a candidate is found (two trains whose routes must cross, as in Vulkanen):
// 1. A layout places the stations and paints lava rivers by random walks, with a few rocks.
// 2. One search with a generous inventory (GEN) lists every solution on the bare board.
// 3. Each solution that uses its own piece counts X is a possible level with inv = X. The
//    solutions that fit in X are its alternatives: what a player could also build.
// 4. Filters from the ratings (docs/human-tester.md, docs/next-features.md):
//    - both trains only ever move towards their goals (staircase routes; hooks and filler bumps
//      that only delay a train read as ugly);
//    - 3 coins on the solution's grass cells leave exactly one solution;
//    - the crash rule should matter: with crashes off, more solutions collect the coins
//      ("several ways seem possible but many have a flaw" was the best-liked quality).
// 5. The best candidates, spread over the layouts (similar boards in one round get dropped),
//    are checked with tools/verify-levels.js and measured with tools/difficulty.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork, spawn } = require('child_process');
const { solve } = require('./verify-levels.js');

const N = 0, E = 1, S = 2, W = 3;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DIRL = 'NESW';
const GEN = { straight: 14, curve: 10, stoneBridge: 8, cross: 1 };

// A layout: board size, the two trains (station cell, start direction, goal station cell and the
// side it is entered from), the directions each train may never move in (staircase rule) and how
// often it may turn back along the other axis (`flips`, default 0; one detour away and back is 1),
// and the lava rivers ('v' = runs top to bottom around column `base`, 'h' = left to right around row `base`).
const LAYOUTS = {
  // Red from the top-left to the bottom-right, blue from the top-right to the bottom-left:
  // they drive towards each other (Askmötet, Glödtrappan, Smältsjön).
  head: { w: 10, h: 7,
    red: { at: [0, 0], start: E, goalAt: [9, 6], goal: W, never: [N, W] },
    blue: { at: [9, 0], start: W, goalAt: [0, 6], goal: E, never: [N, E] },
    rivers: [{ axis: 'v', base: 2 }, { axis: 'v', base: 6 }] },
  // Both trains left to right with their goals swapped (Lavaflätan).
  same: { w: 10, h: 7,
    red: { at: [0, 0], start: E, goalAt: [9, 6], goal: W, never: [N, W] },
    blue: { at: [0, 6], start: E, goalAt: [9, 0], goal: W, never: [S, W] },
    rivers: [{ axis: 'v', base: 2 }, { axis: 'v', base: 6 }] },
  // Experimental, not in the default mix: red from the left side to the right side (one row
  // lower), blue from the top to the bottom, one river each way. (With red's goal on its own row,
  // its only routes away from that row and back were delay hooks.) The two rivers leave a big
  // open grass corner, so the search hits its limit on nearly every board: needs more lava first.
  cross: { w: 10, h: 7,
    red: { at: [0, 2], start: E, goalAt: [9, 4], goal: W, never: [N, W] },
    blue: { at: [3, 0], start: S, goalAt: [6, 6], goal: N, never: [N, W] },
    rivers: [{ axis: 'v', base: 6 }, { axis: 'h', base: 1 }] },
};

// ---------- board generation ----------
function rng(seed) { // mulberry32: nearby seeds give unrelated boards
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeMap(lay, rnd) {
  const { w, h } = lay;
  const m = Array.from({ length: h }, () => Array(w).fill('.'));
  for (const rv of lay.rivers) {
    const len = rv.axis === 'v' ? h : w, lim = rv.axis === 'v' ? w : h;
    let c = rv.base + Math.floor(rnd() * 2);
    for (let t = 0; t < len; t++) {
      const width = rnd() < 0.55 ? 2 : 1;
      const set = (k, ch) => { if (k < 0 || k >= lim) return; if (rv.axis === 'v') m[t][k] = ch; else m[k][t] = ch; };
      for (let k = 0; k < width; k++) set(c + k, '~');
      if (rnd() < 0.18) set(rnd() < 0.5 ? c - 1 : c + width, '#');
      c += rnd() < 0.3 ? -1 : rnd() < 0.43 ? 1 : 0;
      c = Math.max(rv.base - 1, Math.min(rv.base + 1, c));
    }
  }
  // Stations, and grass in front of them (lava there forces a straight bridge run, rocks block)
  const st = [[lay.red.at, 'A', lay.red.start], [lay.red.goalAt, 'B', lay.red.goal],
    [lay.blue.at, 'a', lay.blue.start], [lay.blue.goalAt, 'b', lay.blue.goal]];
  for (const [[x, y], ch, d] of st) {
    m[y][x] = ch;
    const fx = x + DX[d], fy = y + DY[d];
    if (m[fy] && m[fy][fx] !== undefined) m[fy][fx] = '.';
  }
  return m.map((r) => r.join(''));
}

function levelOf(lay, map, inv) {
  return { id: 'gen', name: 'gen', map,
    start: DIRL[lay.red.start], goal: DIRL[lay.red.goal], train: { wagons: 1 },
    train2: { start: DIRL[lay.blue.start], goal: DIRL[lay.blue.goal], wagons: 1 },
    ...(inv ? { inv } : {}) };
}

// Follow a train over a solution: the directions it moves in, or null if it does not arrive.
function trace(map, sol, at, dir) {
  const w = map[0].length, P = new Map(sol.map(([i, t, o]) => [i, [t, o]]));
  let [x, y] = at, d = dir;
  const moves = [d];
  for (let n = 0; n < 300; n++) {
    x += DX[d]; y += DY[d];
    if (x < 0 || y < 0 || x >= w || y >= map.length) return null;
    if (/[ABab]/.test(map[y][x])) return moves;
    const p = P.get(y * w + x);
    if (!p) return null;
    if (p[0] === 'curve') {
      const sides = [p[1], (p[1] + 1) % 4], en = (d + 2) % 4;
      d = sides[0] === en ? sides[1] : sides[1] === en ? sides[0] : -1;
      if (d < 0) return null;
    }
    moves.push(d);
  }
  return null;
}

// A route keeps to the staircase rule: no move in a `never` direction, and at most `flips`
// reversals (north after south, east after west, ...).
function staircase(moves, tr) {
  if (!moves || moves.some((d) => tr.never.includes(d))) return false;
  let flips = 0, lastV = -1, lastH = -1;
  for (const d of moves) {
    if (d === N || d === S) { if (lastV >= 0 && d !== lastV) flips++; lastV = d; }
    else { if (lastH >= 0 && d !== lastH) flips++; lastH = d; }
  }
  return flips <= (tr.flips || 0);
}

const countsOf = (sol) => { const c = {}; for (const [, t] of sol) c[t] = (c[t] || 0) + 1; return c; };
const fits = (c, X) => Object.keys(c).every((t) => c[t] <= (X[t] || 0));

// Coin sets of 3 grass cells on solution k that no other alternative collects. Prefer sets that
// are spread out and not right next to a station.
function coinSets(map, sets, k, alts) {
  const w = map[0].length;
  const nearStation = (i) => { const x = i % w, y = Math.floor(i / w);
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => /[ABab]/.test((map[y + dy] || '')[x + dx] || '')); };
  const cells = [...sets[k]].filter((i) => map[Math.floor(i / w)][i % w] === '.' && !nearStation(i));
  const out = [];
  for (let a = 0; a < cells.length; a++) for (let b = a + 1; b < cells.length; b++) for (let c = b + 1; c < cells.length; c++) {
    const t = [cells[a], cells[b], cells[c]];
    if (alts.some((j) => j !== k && t.every((x) => sets[j].has(x)))) continue;
    const p = t.map((i) => [i % w, Math.floor(i / w)]);
    const d = (u, v) => Math.abs(u[0] - v[0]) + Math.abs(u[1] - v[1]);
    out.push({ coins: p, spread: Math.min(d(p[0], p[1]), d(p[0], p[2]), d(p[1], p[2])) });
  }
  out.sort((u, v) => v.spread - u.spread);
  return out;
}

// One board: the best candidate on it, or null.
function tryBoard(layName, seed, lim) {
  const lay = LAYOUTS[layName], rnd = rng(seed);
  const map = makeMap(lay, rnd);
  let r;
  try { r = solve({ ...levelOf(lay, map), _deep: true, _all: true }, GEN, lim); } catch (e) { return null; }
  if (r.nodes > lim || !r.all || !r.all.length) return null;
  const all = r.all, cnt = all.map(countsOf), sets = all.map((s) => new Set(s.map(([i]) => i)));
  let best = null;
  all.forEach((sol, k) => {
    const X = cnt[k];
    if (!X.cross) return;
    const mr = trace(map, sol, lay.red.at, lay.red.start), mb = trace(map, sol, lay.blue.at, lay.blue.start);
    if (!staircase(mr, lay.red) || !staircase(mb, lay.blue)) return;
    const alts = []; cnt.forEach((c, j) => { if (fits(c, X)) alts.push(j); });
    if (best && alts.length <= best.alts) return;
    const cs = coinSets(map, sets, k, alts);
    if (!cs.length) return;
    best = { k, X, alts: alts.length, coins: cs[0].coins, coinSets: cs.length, sol };
  });
  if (!best) return null;
  // Does the crash rule matter? Count the solutions with these coins when trains never crash.
  const lv = withCoins(levelOf(lay, map, best.X), best.coins);
  // (a short search: it only ranks candidates; the verifier reports the full count later)
  const ncLim = Math.min(lim, 3e6);
  const nc = solve({ ...lv, _deep: true, _noCollide: true }, best.X, ncLim);
  return { layout: layName, seed, map: lv.map, inv: best.X, alts: best.alts, coinSets: best.coinSets,
    noCrash: nc.nodes > ncLim ? null : nc.solutions, sol: best.sol };
}

function withCoins(L, coins) {
  const m = L.map.map((r) => [...r]);
  for (const [x, y] of coins) m[y][x] = 'c';
  return { ...L, map: m.map((r) => r.join('')) };
}

// Candidates whose crashes-off count is unknown rank as if the crash rule mattered a little
const score = (c) => 3 * Math.min(c.noCrash ?? 2, 8) + Math.log2(c.alts);

module.exports = { LAYOUTS, makeMap, rng, tryBoard, staircase, trace };
if (require.main !== module) return;

// ---------- worker ----------
if (process.argv[2] === '--worker') {
  const [layouts, seed0, step, until, lim] = JSON.parse(process.argv[3]);
  let n = 0;
  // A board takes up to a minute or two, so stop starting new ones a little before the end
  while (Date.now() < until - 45000) {
    const seed = seed0 + step * n, lay = layouts[n % layouts.length];
    n++;
    const c = tryBoard(lay, seed, lim);
    process.send(c ? { cand: c } : { tried: 1 });
  }
  process.send({ done: true });
  return;
}

// ---------- main ----------
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const layouts = (args.layouts || 'head,same').split(',');
for (const l of layouts) if (!LAYOUTS[l]) { console.error(`unknown layout '${l}' (have: ${Object.keys(LAYOUTS).join(', ')})`); process.exit(1); }
const minutes = +(args.minutes || 10), workers = +(args.workers || Math.max(1, os.cpus().length - 2));
const pick = +(args.pick || 4), seed = +(args.seed || Date.now() % 100000), lim = +(args.lim || 2e7);
const out = path.resolve(args.out || 'js/testlevels.js');
const report = path.resolve(args.report || path.join(os.tmpdir(), 'tagbanan-generator-report.txt'));
const until = Date.now() + minutes * 60000;

console.log(`Searching ${minutes} min on ${workers} workers, layouts ${layouts.join(', ')}, seed ${seed}`);
const cands = [];
let tried = 0, running = workers;
for (let w = 0; w < workers; w++) {
  const p = fork(__filename, ['--worker', JSON.stringify([layouts, seed * 1000 + w, workers, until, lim])]);
  p.on('message', (m) => {
    if (m.cand) { cands.push(m.cand); tried++; }
    if (m.tried) tried++;
    if (m.done) p.kill();
  });
  p.on('exit', () => { if (--running === 0) finish(); });
}
const ticker = setInterval(() => console.log(`  ${tried} boards, ${cands.length} candidates`), 60000);

function runTool(tool, file, minutesMax) {
  return new Promise((res) => {
    const p = spawn(process.execPath, [path.join(__dirname, tool), file]);
    const timer = setTimeout(() => p.kill(), minutesMax * 60000);
    let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d));
    p.on('close', () => { clearTimeout(timer); res(o.trim()); });
  });
}

async function finish() {
  clearInterval(ticker);
  console.log(`${tried} boards tried, ${cands.length} candidates`);
  if (!cands.length) { console.log('No candidates: try more minutes or other layouts.'); return; }
  // Best first, then take them round-robin over the layouts so one round is not one template
  cands.sort((a, b) => score(b) - score(a));
  const byLay = layouts.map((l) => cands.filter((c) => c.layout === l));
  const shortlist = [];
  for (let i = 0; shortlist.length < pick * 2 && byLay.some((q) => q.length > i); i++) {
    for (const q of byLay) if (q[i] && shortlist.length < pick * 2) shortlist.push(q[i]);
  }
  // Verify and measure the shortlist in parallel; keep those that pass
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tagbanan-gen-'));
  const checked = await Promise.all(shortlist.map(async (c, i) => {
    const L = { id: `gen-${c.layout}-${c.seed}`, name: '', world: 'lava', tip: '', ...levelOf(LAYOUTS[c.layout], c.map, c.inv) };
    L.id = L.name = `gen-${c.layout}-${c.seed}`;
    const f = path.join(tmp, `c${i}.js`);
    fs.writeFileSync(f, 'module.exports = [' + JSON.stringify(L) + '];\n');
    const [v, d] = await Promise.all([runTool('verify-levels.js', f, 15), runTool('difficulty.js', f, 8)]);
    const m = d.match(/score\s+([\d.]+)/);
    return { ...c, L, verify: v, ok: /^OK/.test(v) && !/FAIL/.test(v), diff: m ? +m[1] : null };
  }));
  const kept = [];
  for (const l of layouts) for (const c of checked) if (c.ok && c.layout === l && !kept.includes(c) && kept.filter((k) => k.layout === l).length < Math.ceil(pick / layouts.length)) kept.push(c);
  for (const c of checked) if (c.ok && kept.length < pick && !kept.includes(c)) kept.push(c);
  kept.sort((a, b) => (a.diff || 0) - (b.diff || 0));
  kept.forEach((c, i) => { c.L.name = `Kandidat ${i + 1}`; });

  const body = kept.map((c) => '  ' + JSON.stringify(c.L, null, 2).replace(/\n/g, '\n  ')).join(',\n');
  fs.writeFileSync(out, `// Test levels: candidates to play before they join the game. Not published (.gitignore); open
// them with index.html?test on the local copy. Same format as js/levels.js, plus \`world\`
// (which world's look to use). Check them with: node tools/verify-levels.js js/testlevels.js
// Written by tools/generate-levels.js (seed ${seed}).
const TEST_LEVELS = [
${body}
];

if (typeof module !== 'undefined') module.exports = TEST_LEVELS;
`);
  const CH = { straight: ['|', '-'], curve: ['1', '2', '3', '4'], cross: ['+'], stoneBridge: ['!', '='] };
  const rep = kept.map((c) => {
    const w = c.map[0].length, m = c.map.map((r) => [...r]);
    for (const [i, t, o] of c.sol) m[Math.floor(i / w)][i % w] = CH[t][o];
    return `${c.L.name} (${c.L.id}) difficulty ${c.diff}\n${c.verify}\n` + c.map.map((r, y) => `  ${r}   ${m[y].join('')}`).join('\n');
  }).join('\n\n');
  fs.writeFileSync(report, rep + '\n');
  console.log(`\nWrote ${kept.length} test levels to ${path.relative(process.cwd(), out)} (play: index.html?test)`);
  for (const c of kept) {
    console.log(`  ${c.L.name.padEnd(11)} layout ${c.layout.padEnd(5)} difficulty ${c.diff ?? '?'}  pieces ${Object.values(c.inv).reduce((a, b) => a + b, 0)}` +
      `  alternatives ${c.alts}  with crashes off ${c.noCrash ?? '?'} solutions`);
  }
  const failed = checked.filter((c) => !c.ok).length;
  if (failed) console.log(`  (${failed} shortlisted candidates failed the verifier and were left out)`);
  console.log(`Solutions (spoilers) in ${report}`);
}
