// Level verifier: checks that every level is solvable and that all coins can be
// collected with exactly the pieces given in `inv`.
// Rules mirrored from js/game.js: bridges only on water (and only bridges on water),
// `deliver: n` = the train must reach the goal carrying at least n crates,
// a bridge collapses under a train heavier than its max, load stations change the load,
// a gate (G) is closed until the train has passed its lever (K), then it stays open,
// high ground (`high`) is reached only by ramps (R); a train heavier than CLIMB_MAX cannot go up
// a ramp (going down is always fine), and crossing any other edge between high and low crashes.
// Usage: node tools/verify-levels.js [path/to/levels.js] [level numbers, e.g. 13,14] [json]
const path = require('path');
const MAIN = require.main === module;
const LEVELS = MAIN ? require(path.resolve(process.argv[2] || 'js/levels.js')) : [];
const ONLY = process.argv[3] ? process.argv[3].split(',').map(Number) : null;
const JSON_OUT = process.argv[4] === 'json';

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DIRS = { N: 0, E: 1, S: 2, W: 3 };
const FIXED = { '-': ['straight', 1], '|': ['straight', 0], '+': ['cross', 0],
  '1': ['curve', 0], '2': ['curve', 1], '3': ['curve', 2], '4': ['curve', 3] };

// Bridges are straight pieces; the value is the heaviest train they carry.
const BRIDGE_MAX = { woodBridge: 3, steelBridge: 6 };
const CLIMB_MAX = 4;
const PIECE_KEYS = ['straight', 'curve', 'cross', 'woodBridge', 'steelBridge'];

function conns(p) {
  if (p.type === 'straight' || BRIDGE_MAX[p.type]) return [[p.o, p.o + 2]];
  if (p.type === 'curve') return [[p.o, (p.o + 1) % 4]];
  return [[0, 2], [1, 3]];
}
function exitFor(p, entry) {
  for (const [a, b] of conns(p)) { if (a === entry) return b; if (b === entry) return a; }
  return -1;
}

// Optional random order of the pieces tried (used by tools/difficulty.js to measure "blind
// steps": how long a search without insight takes to find a solution with all coins).
let RNG = null;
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
  // Gates and levers: cell index -> { k, ns }
  const gates = new Map(), levers = new Map();
  (L.gates || []).forEach((g, k) => {
    for (const [at, axis, ch, map] of [[g.at, g.axis, 'G', gates], [g.lever, g.leverAxis, 'K', levers]]) {
      if (!['NS', 'EW'].includes(axis) || L.map[at[1]][at[0]] !== ch) throw new Error(`${L.name}: bad gate config ${JSON.stringify(g)}`);
      map.set(at[1] * W + at[0], { k, ns: axis === 'NS' });
    }
  });
  let open = 0; // bit k set = gate k is open
  // Load stations: cell index -> { ns, delta }
  const cargo = new Map();
  for (const cg of (L.cargo || [])) {
    if (!['load', 'unload'].includes(cg.kind) || !['NS', 'EW'].includes(cg.axis)) throw new Error(`${L.name}: bad cargo config ${JSON.stringify(cg)}`);
    const i = cg.at[1] * W + cg.at[0];
    if (L.map[cg.at[1]][cg.at[0]] !== 'L') throw new Error(`${L.name}: cargo config at ${cg.at} is not on an L cell`);
    cargo.set(i, { ns: cg.axis === 'NS', delta: cg.kind === 'load' ? 1 : -1 });
  }
  // High ground and ramps. A ramp is low at its foot and high at its top.
  const ramps = new Map(); // cell index -> up direction
  if (L.high && (L.high.length !== H || L.high.some((r) => r.length !== W || !/^[.^]+$/.test(r)))) throw new Error(`${L.name}: high must match the map size and use only . and ^`);
  const isHigh = (x, y) => !!(L.high && L.high[y][x] === '^');
  for (const r of L.ramps || []) {
    const [x, y] = r.at, up = DIRS[r.up];
    if (L.map[y][x] !== 'R' || up === undefined) throw new Error(`${L.name}: bad ramp config ${JSON.stringify(r)}`);
    const tx = x + DX[up], ty = y + DY[up], fx = x - DX[up], fy = y - DY[up];
    const inside = (a, b) => a >= 0 && b >= 0 && a < W && b < H;
    if (!inside(tx, ty) || !inside(fx, fy) || !isHigh(tx, ty) || isHigh(fx, fy) || L.map[ty][tx] === 'R' || L.map[fy][fx] === 'R' || isHigh(x, y)) {
      throw new Error(`${L.name}: ramp at ${r.at} must go from low ground up to high ground`);
    }
    ramps.set(y * W + x, up);
  }
  const climbMax = L._climbMax || CLIMB_MAX;
  const edgeH = (i, side) => (ramps.has(i) ? (side === ramps.get(i) ? 1 : 0) : isHigh(i % W, Math.floor(i / W)) ? 1 : 0);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].ch === 'R' && !ramps.has(i)) throw new Error(`${L.name}: ramp without config at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'O' && !portals.has(i)) throw new Error(`${L.name}: tunnel cell without pair at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'Y' && !switches.has(i)) throw new Error(`${L.name}: switch cell without config at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'L' && !cargo.has(i)) throw new Error(`${L.name}: load station without config at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'G' && !gates.has(i)) throw new Error(`${L.name}: gate without config at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'K' && !levers.has(i)) throw new Error(`${L.name}: lever without config at ${i % W},${Math.floor(i / W)}`);
  }
  for (const k of Object.keys(inv)) if (!PIECE_KEYS.includes(k)) throw new Error(`${L.name}: unknown piece type '${k}' in inv`);
  const train = { wagons: 2, load: 0, ...(L.train || {}) };
  if (train.load < 0 || train.load > train.wagons) throw new Error(`${L.name}: train load must be between 0 and the number of wagons`);
  const deliver = L.deliver || 0;
  if (deliver > train.wagons) throw new Error(`${L.name}: deliver is more than the wagons can carry`);
  let load = train.load;
  const weight = () => 1 + train.wagons + load;
  const sd = DIRS[L.start], gs = DIRS[L.goal];
  const res = { anyMin: null, maxCoins: -1, best: null, coinCount, nodes: 0, solutions: 0, firstFull: null };
  const placed = new Map();
  const left = { ...inv };
  let swState = 0;

  function rec(x, y, dir, got, used, seen) {
    if (res.stop || ++res.nodes > nodeLimit) return;
    const nx = x + DX[dir], ny = y + DY[dir], entry = (dir + 2) % 4;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
    const i = ny * W + nx, c = cells[i];
    if (edgeH(y * W + x, dir) !== edgeH(i, entry)) return; // off a cliff or into one
    if (c.ch === 'B') {
      if (entry !== gs) return;
      if (load < deliver) return; // must arrive with enough crates
      const n = got.size;
      if (n === coinCount) { res.solutions++; if (res.firstFull === null) res.firstFull = res.nodes; if (RNG) res.stop = true; }
      if (res.anyMin === null || used < res.anyMin) res.anyMin = used;
      if (n > res.maxCoins || (n === res.maxCoins && used < res.best.used)) {
        const counts = {};
        for (const p of placed.values()) counts[p.type] = (counts[p.type] || 0) + 1;
        res.maxCoins = n;
        res.best = { used, counts, placed: [...placed.entries()].map(([k, p]) => [k, p.type, p.o]) };
      }
      return;
    }
    const rem = PIECE_KEYS.reduce((n, k) => n + (left[k] || 0), 0);
    if (!L.tunnels && !L.switches && Math.abs(nx - goal[0]) + Math.abs(ny - goal[1]) - 1 > rem + 2) return;
    const key = i * 4 + entry + ':' + swState + ':' + load + ':' + open;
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
      if (c.ch === 'G') {
        const g = gates.get(i);
        if ((entry % 2 === 0) !== g.ns || !(open & (1 << g.k))) return; // wrong way or still closed
        rec(nx, ny, (entry + 2) % 4, got, used, seen);
        return;
      }
      if (c.ch === 'K') {
        const g = levers.get(i);
        if ((entry % 2 === 0) !== g.ns) return;
        const before = open;
        open |= 1 << g.k;
        rec(nx, ny, (entry + 2) % 4, got, used, seen);
        open = before;
        return;
      }
      if (c.ch === 'R') {
        const up = ramps.get(i);
        if (entry % 2 !== up % 2) return;
        if (entry === (up + 2) % 4 && weight() > climbMax) return; // too heavy to climb
        rec(nx, ny, (entry + 2) % 4, got, used, seen);
        return;
      }
      if (c.ch === 'L') {
        const cg = cargo.get(i);
        if ((entry % 2 === 0) !== cg.ns) return;
        const before = load;
        load = Math.max(0, Math.min(train.wagons, load + cg.delta));
        rec(nx, ny, (entry + 2) % 4, got, used, seen);
        load = before;
        return;
      }
      const p = c.fixed || placed.get(i);
      if (p) {
        if (BRIDGE_MAX[p.type] && weight() > BRIDGE_MAX[p.type]) return; // collapses
        const ex = exitFor(p, entry);
        if (ex >= 0) rec(nx, ny, ex, withCoin, used, seen);
        return;
      }
      if (!'.c~'.includes(c.ch)) return;
      const so = entry % 2 === 0 ? 0 : 1;
      const opts = [];
      if (c.ch === '~') {
        for (const b of ['woodBridge', 'steelBridge']) if (weight() <= BRIDGE_MAX[b]) opts.push([b, so, (entry + 2) % 4]);
      } else {
        opts.push(['straight', so, (entry + 2) % 4]);
        for (const ex of [(entry + 1) % 4, (entry + 3) % 4]) {
          opts.push(['curve', ((ex + 1) % 4 === entry) ? ex : entry, ex]);
        }
        opts.push(['cross', 0, (entry + 2) % 4]);
      }
      if (RNG) for (let k = opts.length - 1; k > 0; k--) { const j = Math.floor(RNG() * (k + 1)); [opts[k], opts[j]] = [opts[j], opts[k]]; }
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

module.exports = { solve, setRng: (r) => { RNG = r; } };
if (!MAIN) return;

if (JSON_OUT) {
  console.log(JSON.stringify(LEVELS.map((L) => solve(L, L.inv).best.placed)));
  process.exit(0);
}

let ok = true;
const ids = new Set();
for (const L of LEVELS) {
  if (!L.id || ids.has(L.id)) { console.log(`FAIL ${L.name}: missing or duplicate id '${L.id}'`); ok = false; }
  ids.add(L.id);
}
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
  if (L.gates) {
    // Diagnostics: do the gates matter? Gates and levers become plain track (always open).
    const free = { ...L, gates: undefined, map: L.map.map((row, y) => [...row].map((ch, x) => {
      if (ch !== 'G' && ch !== 'K') return ch;
      const g = L.gates.find((q) => (q.at[0] === x && q.at[1] === y) || (q.lever[0] === x && q.lever[1] === y));
      const axis = g.at[0] === x && g.at[1] === y ? g.axis : g.leverAxis;
      return axis === 'NS' ? '|' : '-';
    }).join('')) };
    const r5 = solve(free, L.inv, 5e6);
    extra += ` | gates always open: ${r5.anyMin === null ? 'unsolvable' : r5.maxCoins + ' coins, ' + r5.best.used + ' pieces'}`;
  }
  if (L.cargo) {
    // Diagnostics: is loading/unloading actually needed? Load stations become plain track.
    const flat = { ...L, cargo: undefined, map: L.map.map((row, y) => [...row].map((ch, x) => {
      if (ch !== 'L') return ch;
      return L.cargo.find((cg) => cg.at[0] === x && cg.at[1] === y).axis === 'NS' ? '|' : '-';
    }).join('')) };
    const r4 = solve(flat, L.inv, 5e6);
    extra += ` | without load changes: ${r4.anyMin === null ? 'unsolvable' : r4.maxCoins + ' coins'}`;
  }
  if (L.ramps) {
    // Diagnostics: does the climb limit matter? Without it, does the level get more solutions?
    const r6 = solve({ ...L, _climbMax: 99 }, L.inv, 5e6);
    extra += ` | solutions ${r.solutions}, no climb limit: ${r6.anyMin === null ? 'unsolvable' : r6.maxCoins + ' coins, ' + r6.solutions + ' solutions'}`;
  }
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${k + 1}. ${L.name}: coins ${r.maxCoins}/${r.coinCount}, pieces ${r.best ? r.best.used : '-'} ${counts}${r.nodes > 3e7 ? ' (search limit hit)' : ''}${extra}`);
});
process.exit(ok ? 0 : 1);
