// Level verifier: checks every level is solvable and all coins reachable with the given pieces.
// Usage: node tools/verify-levels.js [js/levels.js] [levelNumbers e.g. 3,4]
const LEVELS = require(require("path").resolve(process.argv[2] || "js/levels.js"));
const ONLY = process.argv[3] ? process.argv[3].split(',').map(Number) : null;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DIRS = { N: 0, E: 1, S: 2, W: 3 };
const FIXED = { '-': ['straight', 1], '|': ['straight', 0], '+': ['cross', 0],
  '1': ['curve', 0], '2': ['curve', 1], '3': ['curve', 2], '4': ['curve', 3] };
function conns(type, o) {
  if (type === 'straight') return [[o, o + 2]];
  if (type === 'curve') return [[o, (o + 1) % 4]];
  return [[0, 2], [1, 3]];
}
function exitFor(p, entry) {
  for (const [a, b] of conns(p.type, p.o)) { if (a === entry) return b; if (b === entry) return a; }
  return -1;
}

function solve(L, inv) {
  const H = L.map.length, W = L.map[0].length;
  const cells = []; let start, goal; const coins = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = L.map[y][x];
    if (L.map[y].length !== W) throw new Error('ragged map ' + L.name);
    const c = { ch, fixed: FIXED[ch] ? { type: FIXED[ch][0], o: FIXED[ch][1] } : null };
    if (ch === 'A') start = [x, y]; if (ch === 'B') goal = [x, y];
    if (ch === 'c') coins.push(y * W + x);
    cells.push(c);
  }
  const sd = DIRS[L.start], gs = DIRS[L.goal];
  let best = null; // {coins, pieces, counts}
  const results = { anyMin: null, maxCoins: -1, bestForMax: null };
  const placed = new Map();
  const left = { ...inv };
  let nodes = 0;
  function rec(x, y, dir, got, used, seen) {
    if (++nodes > 3e7) return;
    const nx = x + DX[dir], ny = y + DY[dir], entry = (dir + 2) % 4;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
    const i = ny * W + nx, c = cells[i];
    if (c.ch === 'B') {
      if (entry !== gs) return;
      const n = got.size;
      const counts = {}; for (const p of placed.values()) counts[p.type] = (counts[p.type] || 0) + 1;
      if (!results.anyMin || used < results.anyMin) results.anyMin = used;
      if (n > results.maxCoins || (n === results.maxCoins && used < results.bestForMax.used)) {
        results.maxCoins = n; results.bestForMax = { used, counts, placed: [...placed.entries()].map(([i, p]) => [i, p.type, p.o]) };
      }
      return;
    }
    const rem = left.straight + left.curve + left.cross;
    if (Math.abs(nx - goal[0]) + Math.abs(ny - goal[1]) - 1 > rem + 2) return;
    const key = i * 4 + entry;
    if (seen.has(key)) return;
    const p = c.fixed || placed.get(i);
    const addCoin = (g) => { if (c.ch === 'c' && !g.has(i)) { const s = new Set(g); s.add(i); return s; } return g; };
    if (p) {
      const ex = exitFor(p, entry); if (ex < 0) return;
      seen.add(key); rec(nx, ny, ex, addCoin(got), used, seen); seen.delete(key); return;
    }
    if (!'.c~'.includes(c.ch)) return;
    const opts = [];
    opts.push(['straight', entry % 2 === 0 ? 0 : 1, (entry + 2) % 4]);
    if (c.ch !== '~') {
      for (const ex of [(entry + 1) % 4, (entry + 3) % 4]) {
        const o = ((ex + 1) % 4 === entry) ? ex : entry; // curve o connects o,o+1
        opts.push(['curve', o, ex]);
      }
      opts.push(['cross', 0, (entry + 2) % 4]);
    }
    for (const [type, o, ex] of opts) {
      if (!left[type]) continue;
      left[type]--; placed.set(i, { type, o }); seen.add(key);
      rec(nx, ny, ex, addCoin(got), used + 1, seen);
      seen.delete(key); placed.delete(i); left[type]++;
    }
  }
  rec(start[0], start[1], sd, new Set(), 0, new Set());
  return { ...results, totalCoins: coins.length, nodes };
}

if (process.argv[4] === 'json') { const out = LEVELS.map((L) => solve(L, L.inv).bestForMax.placed); console.log(JSON.stringify(out)); process.exit(0); }
LEVELS.forEach((L, k) => {
  if (ONLY && !ONLY.includes(k + 1)) return;
  const r = solve(L, L.inv);
  const big = { straight: 30, curve: 30, cross: 3 };
  const u = solve(L, { straight: L.inv.straight + 6, curve: L.inv.curve + 6, cross: L.inv.cross + 1 });
  console.log(`${k + 1} ${L.name}: givenInv solvable=${r.anyMin !== null} maxCoins=${r.maxCoins}/${r.totalCoins} best=${JSON.stringify(r.bestForMax)} | looser: maxCoins=${u.maxCoins} best=${JSON.stringify(u.bestForMax)} nodes=${r.nodes}+${u.nodes}`);
});
