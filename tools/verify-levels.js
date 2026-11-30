// Level verifier: checks that every level is solvable and that all coins can be
// collected with exactly the pieces given in `inv`.
// Usage: node tools/verify-levels.js [path/to/levels.js] [level numbers, e.g. 13,14] [json]
const path = require('path');
const LEVELS = require(path.resolve(process.argv[2] || 'js/levels.js'));
const ONLY = process.argv[3] ? process.argv[3].split(',').map(Number) : null;
const JSON_OUT = process.argv[4] === 'json';

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DIRS = { N: 0, E: 1, S: 2, W: 3 };
const FIXED = { '-': ['straight', 1], '|': ['straight', 0], '+': ['cross', 0],
  '1': ['curve', 0], '2': ['curve', 1], '3': ['curve', 2], '4': ['curve', 3] };

function conns(p) {
  if (p.type === 'straight') return [[p.o, p.o + 2]];
  if (p.type === 'curve') return [[p.o, (p.o + 1) % 4]];
  return [[0, 2], [1, 3]];
}
function exitFor(p, entry) {
  for (const [a, b] of conns(p)) { if (a === entry) return b; if (b === entry) return a; }
  return -1;
}

function solve(L, inv, nodeLimit = 3e7) {
  const H = L.map.length, W = L.map[0].length;
  const cells = []; let start, goal; let coinCount = 0;
  for (let y = 0; y < H; y++) {
    if (L.map[y].length !== W) throw new Error('ragged map in ' + L.name);
    for (let x = 0; x < W; x++) {
      const ch = L.map[y][x];
      cells.push({ ch, fixed: FIXED[ch] ? { type: FIXED[ch][0], o: FIXED[ch][1] } : null });
      if (ch === 'A') start = [x, y];
      if (ch === 'B') goal = [x, y];
      if (ch === 'c') coinCount++;
    }
  }
  // Tunnels: portal index -> { side, to: [x, y], outDir }
  const portals = new Map();
  for (const [[ax, ay, as], [bx, by, bs]] of (L.tunnels || [])) {
    portals.set(ay * W + ax, { side: DIRS[as], to: [bx, by], outDir: DIRS[bs] });
    portals.set(by * W + bx, { side: DIRS[bs], to: [ax, ay], outDir: DIRS[as] });
  }
  // Switches: cell index -> { k, stem, a, b }
  const switches = new Map();
  (L.switches || []).forEach((s, k) => {
    switches.set(s.at[1] * W + s.at[0], { k, stem: DIRS[s.stem], a: DIRS[s.a], b: DIRS[s.b] });
  });
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].ch === 'O' && !portals.has(i)) throw new Error(`${L.name}: tunnel cell without pair at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'Y' && !switches.has(i)) throw new Error(`${L.name}: switch cell without config at ${i % W},${Math.floor(i / W)}`);
  }
  const sd = DIRS[L.start], gs = DIRS[L.goal];
  const res = { anyMin: null, maxCoins: -1, best: null, coinCount, nodes: 0 };
  const placed = new Map();
  const left = { ...inv };
  let swState = 0;

  function rec(x, y, dir, got, used, seen) {
    if (++res.nodes > nodeLimit) return;
    const nx = x + DX[dir], ny = y + DY[dir], entry = (dir + 2) % 4;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
    const i = ny * W + nx, c = cells[i];
    if (c.ch === 'B') {
      if (entry !== gs) return;
      const n = got.size;
      if (res.anyMin === null || used < res.anyMin) res.anyMin = used;
      if (n > res.maxCoins || (n === res.maxCoins && used < res.best.used)) {
        const counts = {};
        for (const p of placed.values()) counts[p.type] = (counts[p.type] || 0) + 1;
        res.maxCoins = n;
        res.best = { used, counts, placed: [...placed.entries()].map(([k, p]) => [k, p.type, p.o]) };
      }
      return;
    }
    const rem = left.straight + left.curve + left.cross;
    if (!L.tunnels && !L.switches && Math.abs(nx - goal[0]) + Math.abs(ny - goal[1]) - 1 > rem + 2) return;
    const key = i * 4 + entry + ':' + swState;
    if (seen.has(key)) return;
    seen.add(key);
    const withCoin = (c.ch === 'c' && !got.has(i)) ? new Set([...got, i]) : got;
    try {
      if (c.ch === 'O') {
        const p = portals.get(i);
        if (entry !== p.side) return;
        const [tx, ty] = p.to;
        rec(tx, ty, p.outDir, got, used, seen);
        return;
      }
      if (c.ch === 'Y') {
        const s = switches.get(i);
        if (entry === s.stem) {
          const bit = 1 << s.k;
          const ex = (swState & bit) ? s.b : s.a;
          swState ^= bit;
          rec(nx, ny, ex, got, used, seen);
          swState ^= bit;
        } else if (entry === s.a || entry === s.b) {
          rec(nx, ny, s.stem, got, used, seen);
        }
        return;
      }
      const p = c.fixed || placed.get(i);
      if (p) {
        const ex = exitFor(p, entry);
        if (ex >= 0) rec(nx, ny, ex, withCoin, used, seen);
        return;
      }
      if (!'.c~'.includes(c.ch)) return;
      const opts = [['straight', entry % 2 === 0 ? 0 : 1, (entry + 2) % 4]];
      if (c.ch !== '~') {
        for (const ex of [(entry + 1) % 4, (entry + 3) % 4]) {
          opts.push(['curve', ((ex + 1) % 4 === entry) ? ex : entry, ex]);
        }
        opts.push(['cross', 0, (entry + 2) % 4]);
      }
      for (const [type, o, ex] of opts) {
        if (!left[type]) continue;
        left[type]--; placed.set(i, { type, o });
        rec(nx, ny, ex, withCoin, used + 1, seen);
        placed.delete(i); left[type]++;
      }
    } finally {
      seen.delete(key);
    }
  }
  rec(start[0], start[1], sd, new Set(), 0, new Set());
  return res;
}

if (JSON_OUT) {
  console.log(JSON.stringify(LEVELS.map((L) => solve(L, L.inv).best.placed)));
  process.exit(0);
}

let ok = true;
LEVELS.forEach((L, k) => {
  if (ONLY && !ONLY.includes(k + 1)) return;
  const r = solve(L, L.inv);
  const pass = r.anyMin !== null && r.maxCoins === r.coinCount;
  if (!pass) ok = false;
  const counts = r.best ? JSON.stringify(r.best.counts) : '-';
  let extra = '';
  if (L.tunnels || L.switches || process.argv[5] === 'nocross') {
    // Diagnostics: how many coins without the special elements / without crossings?
    const plain = { ...L, map: L.map.map((r) => r.replace(/[OY]/g, '#')), tunnels: undefined, switches: undefined };
    const r2 = solve(plain, { ...L.inv, straight: L.inv.straight + 4, curve: L.inv.curve + 4 }, 5e6);
    extra += ` | without tunnels/switches: ${r2.anyMin === null ? 'unsolvable' : r2.maxCoins + ' coins'}`;
    const r3 = solve(L, { ...L.inv, cross: 0, straight: L.inv.straight + 2, curve: L.inv.curve + 2 }, 5e6);
    extra += ` | without crossing: ${r3.anyMin === null ? 'unsolvable' : r3.maxCoins + ' coins'}`;
  }
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${k + 1}. ${L.name}: coins ${r.maxCoins}/${r.coinCount}, pieces ${r.best ? r.best.used : '-'} ${counts}${r.nodes > 3e7 ? ' (search limit hit)' : ''}${extra}`);
});
process.exit(ok ? 0 : 1);
