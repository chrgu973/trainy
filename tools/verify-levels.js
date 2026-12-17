// Level verifier: checks that every level is solvable and that all coins can be
// collected with exactly the pieces given in `inv`.
// Rules mirrored from js/game.js: bridges only on water (and only bridges on water),
// `deliver: n` = the train must reach the goal carrying at least n crates,
// a bridge collapses under a train heavier than its max, load stations change the load,
// a gate (G) is closed until the train has passed its lever (K), then it stays open,
// high ground (`high`) is reached only by ramps (R); a train heavier than CLIMB_MAX cannot go up
// a ramp (going down is always fine), and crossing any other edge between high and low crashes.
// `water: n` in a train: every cell it drives onto uses one unit; on a cell next to a water
// tower (V) it fills up to n; with no water left it stops.
// `stops` (H cells): the red train must halt at them in order (1, 2, ...) before the goal; at its
// next stop it waits (like a signal) and couples `pick` parked wagons or leaves `drop` wagons.
// `train2` adds a blue train from a to b, `train3` a green one from d to e; all leave at once and
// must not touch (solveMulti).
// Options for other tools (set on the level object passed to solve): _all = also return every
// solution with all coins as res.all ([cell index, piece type, orientation] lists); _deep = always
// use the full two-train search with its lower bound; _noCollide = trains never crash.
// `inv` is a maximum: a solution may leave pieces unused.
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
// A stone bridge carries any train but only once: it crumbles behind the first train, and
// entering it again fails (for any train). L._noCrumble = they never crumble (diagnostics).
const isBridge = (t) => !!BRIDGE_MAX[t] || t === 'stoneBridge';
const CLIMB_MAX = 4;
// A signal is a straight piece where the train stops in the middle and waits (WAIT_T).
// ySwitch / sideSwitch: switches the player places (same as pieceSwitch() in js/game.js).
const PIECE_KEYS = ['straight', 'curve', 'cross', 'woodBridge', 'steelBridge', 'stoneBridge', 'signal', 'ySwitch', 'sideSwitch'];
const SWITCH_ORIENTS = { ySwitch: 8, sideSwitch: 16 };
function pieceSwitch(p) {
  if (p.type === 'ySwitch') {
    const stem = p.o >> 1, l = (stem + 1) % 4, r = (stem + 3) % 4;
    return p.o & 1 ? { stem, a: r, b: l } : { stem, a: l, b: r };
  }
  const stem = (p.o >> 1) & 3, curve = p.o >> 3 ? (stem + 3) % 4 : (stem + 1) % 4, straight = (stem + 2) % 4;
  return p.o & 1 ? { stem, a: curve, b: straight } : { stem, a: straight, b: curve };
}
// Ways to put a switch on a free cell for a train coming in at `entry`: [type, o, exit, state
// after]. From the stem it takes branch a and the switch turns to b; from a branch it goes to
// the stem and the switch stays (which branch is first still matters for later trains).
function switchOpts(left, entry) {
  const out = [];
  for (const type of ['ySwitch', 'sideSwitch']) {
    if (!left[type]) continue;
    for (let o = 0; o < SWITCH_ORIENTS[type]; o++) {
      const sw = pieceSwitch({ type, o });
      if (entry === sw.stem) out.push([type, o, sw.a, 1]);
      else if (entry === sw.a || entry === sw.b) out.push([type, o, sw.stem, 0]);
    }
  }
  return out;
}

function conns(p) {
  if (SWITCH_ORIENTS[p.type]) { const sw = pieceSwitch(p); return [[sw.stem, sw.a], [sw.stem, sw.b]]; }
  if (p.type === 'straight' || p.type === 'signal' || isBridge(p.type)) return [[p.o, p.o + 2]];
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

// Reads and checks a level: cells, tunnels, switches, gates, load stations, ramps, trains.
function setup(L, inv) {
  const H = L.map.length, W = L.map[0].length;
  const cells = []; let start, goal; let coinCount = 0;
  const others = { a: null, b: null, d: null, e: null };
  for (let y = 0; y < H; y++) {
    if (L.map[y].length !== W) throw new Error('ragged map in ' + L.name);
    for (let x = 0; x < W; x++) {
      const ch = L.map[y][x];
      cells.push({ ch, fixed: FIXED[ch] ? { type: FIXED[ch][0], o: FIXED[ch][1] } : null });
      if (ch === 'A') start = [x, y];
      if (ch === 'B') goal = [x, y];
      if (ch in others) others[ch] = [x, y];
      if (ch === 'c') coinCount++;
    }
  }
  const count = (ch) => L.map.join('').split(ch).length - 1;
  // fixed track cells: a train can cross them without using pieces, so the distance bounds
  // allow for them. (Not in the random blind runs of tools/difficulty.js, so the blind steps
  // stay comparable with the measurements made before; the exhaustive results were the same.)
  const nFixed = RNG ? 0 : cells.filter((c) => c.fixed || c.ch === 'H').length;
  if (count('A') !== 1 || count('B') !== 1) throw new Error(`${L.name}: needs exactly one A and one B`);
  // swap: true in train2 = only two stations; the blue train goes from B to A (they swap)
  const swap = !!(L.train2 && L.train2.swap);
  if (L.train2 && !swap ? count('a') !== 1 || count('b') !== 1 : count('a') + count('b') > 0) {
    throw new Error(`${L.name}: a second train needs train2 and exactly one a and one b`);
  }
  if (L.train3 ? !L.train2 || count('d') !== 1 || count('e') !== 1 : count('d') + count('e') > 0) {
    throw new Error(`${L.name}: a third train needs train2, train3 and exactly one d and one e`);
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
    switches.set(s.at[1] * W + s.at[0], { k, stem: DIRS[s.stem], a: DIRS[s.a], b: DIRS[s.b], lever: !!s.lever });
  });
  // Gates and levers: cell index -> { k, ns } (gate levers) or { sk, ns } (switch levers)
  const gates = new Map(), levers = new Map();
  (L.switches || []).forEach((s, k) => {
    if (!s.lever) return;
    if (!['NS', 'EW'].includes(s.leverAxis) || L.map[s.lever[1]][s.lever[0]] !== 'K') throw new Error(`${L.name}: bad switch lever ${JSON.stringify(s)}`);
    levers.set(s.lever[1] * W + s.lever[0], { sk: k, ns: s.leverAxis === 'NS' });
  });
  (L.gates || []).forEach((g, k) => {
    for (const [at, axis, ch, map] of [[g.at, g.axis, 'G', gates], [g.lever, g.leverAxis, 'K', levers]]) {
      if (!['NS', 'EW'].includes(axis) || L.map[at[1]][at[0]] !== ch) throw new Error(`${L.name}: bad gate config ${JSON.stringify(g)}`);
      map.set(at[1] * W + at[0], { k, ns: axis === 'NS' });
    }
  });
  // Load stations: cell index -> { ns, delta }
  const cargo = new Map();
  for (const cg of (L.cargo || [])) {
    if (!['load', 'unload'].includes(cg.kind) || !['NS', 'EW'].includes(cg.axis)) throw new Error(`${L.name}: bad cargo config ${JSON.stringify(cg)}`);
    const i = cg.at[1] * W + cg.at[0];
    if (L.map[cg.at[1]][cg.at[0]] !== 'L') throw new Error(`${L.name}: cargo config at ${cg.at} is not on an L cell`);
    cargo.set(i, { ns: cg.axis === 'NS', delta: cg.kind === 'load' ? 1 : -1 });
  }
  // Stops of the red train, in order: cell index -> { n, ns, pick, drop }
  const stops = new Map();
  (L.stops || []).forEach((st, n) => {
    if (!['NS', 'EW'].includes(st.axis) || !L.map[st.at[1]] || L.map[st.at[1]][st.at[0]] !== 'H' || (st.pick && st.drop)) throw new Error(`${L.name}: bad stop config ${JSON.stringify(st)}`);
    stops.set(st.at[1] * W + st.at[0], { n, ns: st.axis === 'NS', pick: st.pick || 0, drop: st.drop || 0 });
  });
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
    if (cells[i].ch === 'H' && !stops.has(i)) throw new Error(`${L.name}: stop without config at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'L' && !cargo.has(i)) throw new Error(`${L.name}: load station without config at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'G' && !gates.has(i)) throw new Error(`${L.name}: gate without config at ${i % W},${Math.floor(i / W)}`);
    if (cells[i].ch === 'K' && !levers.has(i)) throw new Error(`${L.name}: lever without config at ${i % W},${Math.floor(i / W)}`);
  }
  // Zebra herd: a closed trail of z cells (the herd starts at Z) it walks round for ever,
  // `herd: { dir, len, speed }`. Its lap is a list of segments like a train's route.
  let herd = null;
  if (L.herd) {
    if (count('Z') !== 1) throw new Error(`${L.name}: a herd needs exactly one Z`);
    const isTrail = (x, y) => x >= 0 && y >= 0 && x < W && y < H && 'zZ'.includes(L.map[y][x]);
    const sides = (x, y) => [0, 1, 2, 3].filter((d) => isTrail(x + DX[d], y + DY[d]));
    let nTrail = 0;
    for (let i = 0; i < cells.length; i++) {
      if (!'zZ'.includes(cells[i].ch)) continue;
      nTrail++;
      if (sides(i % W, Math.floor(i / W)).length !== 2) throw new Error(`${L.name}: the trail must be one simple loop (at ${i % W},${Math.floor(i / W)})`);
    }
    const zi = L.map.join('').indexOf('Z'), zx = zi % W, zy = Math.floor(zi / W);
    let to = DIRS[L.herd.dir];
    if (!sides(zx, zy).includes(to)) throw new Error(`${L.name}: herd.dir must lead along the trail`);
    let x = zx, y = zy, from = sides(zx, zy).find((d) => d !== to);
    const segs = [];
    for (;;) {
      segs.push({ x, y, from, to, kind: 'normal' });
      x += DX[to]; y += DY[to]; from = opp(to);
      if (x === zx && y === zy) break;
      to = sides(x, y).find((d) => d !== from);
    }
    if (segs.length !== nTrail) throw new Error(`${L.name}: the trail must be one loop`);
    const cum = [0];
    for (const sg of segs) cum.push(cum[cum.length - 1] + segLength(sg));
    herd = { segs, cum, lap: cum[segs.length], d0: segLength(segs[0]) / 2, v: L.herd.speed || 1, len: L.herd.len || 3 };
  } else if (count('z') + count('Z')) throw new Error(`${L.name}: a trail needs herd`);
  for (const k of Object.keys(inv)) if (!PIECE_KEYS.includes(k)) throw new Error(`${L.name}: unknown piece type '${k}' in inv`);
  const train = { wagons: 2, load: 0, ...(L.train || {}) };
  if (train.load < 0 || train.load > train.wagons) throw new Error(`${L.name}: train load must be between 0 and the number of wagons`);
  const deliver = L.deliver || 0;
  const picked = (L.stops || []).reduce((n, st) => n + (st.pick || 0), 0); // wagons coupled at stops
  if (deliver > train.wagons + picked) throw new Error(`${L.name}: deliver is more than the wagons can carry`);
  const sd = DIRS[L.start], gs = DIRS[L.goal];
  // All trains: the red one (A to B), with train2 the blue one (a to b), with train3 the green one (d to e)
  // delay: n = the train leaves its station n time units after the start
  const trains = [{ start, goal, sd, gs, wagons: train.wagons, load: train.load, deliver, speed: train.fast ? FAST : 1, delay: train.delay || 0, water: train.water || 0 }];
  [[L.train2, 'a', 'b'], [L.train3, 'd', 'e']].forEach(([def, sc, gc], k) => {
    if (!def) return;
    const t2 = { wagons: 2, load: 0, deliver: 0, ...def };
    if (k === 0 && swap) { // leaves B the way the red train comes in, arrives at A the way red leaves
      trains.push({ start: goal, goal: start, sd: gs, gs: sd, wagons: t2.wagons, load: t2.load, deliver: t2.deliver, speed: t2.fast ? FAST : 1, delay: t2.delay || 0, water: t2.water || 0 });
      return;
    }
    if (DIRS[t2.start] === undefined || DIRS[t2.goal] === undefined) throw new Error(`${L.name}: train${k + 2} needs start and goal sides`);
    if (t2.load < 0 || t2.load > t2.wagons || t2.deliver > t2.wagons) throw new Error(`${L.name}: bad train${k + 2} load or deliver`);
    trains.push({ start: others[sc], goal: others[gc], sd: DIRS[t2.start], gs: DIRS[t2.goal], wagons: t2.wagons, load: t2.load, deliver: t2.deliver, speed: t2.fast ? FAST : 1, delay: t2.delay || 0, water: t2.water || 0 });
  });
  // Cells next to a water tower (V): a train driving onto one fills up
  const nearTower = new Set();
  cells.forEach((c, i) => {
    if (c.ch !== 'V') return;
    const x = i % W, y = Math.floor(i / W);
    for (let d = 0; d < 4; d++) { const nx = x + DX[d], ny = y + DY[d]; if (nx >= 0 && ny >= 0 && nx < W && ny < H) nearTower.add(ny * W + nx); }
  });
  return { stops, nearTower, H, W, cells, start, goal, coinCount, portals, switches, gates, levers, cargo, ramps, climbMax, edgeH, train, deliver, sd, gs, trains, nFixed, herd };
}

function solve(L, inv, nodeLimit = 3e7) {
  if (L.train2 || L.herd) return solveMulti(L, inv, nodeLimit);
  const { H, W, cells, goal, start, coinCount, portals, switches, gates, levers, cargo, ramps, climbMax, edgeH, train, deliver, sd, gs, nFixed, nearTower, stops } = setup(L, inv);
  const WMAX = L._noWater ? 0 : train.water || 0;
  let water = WMAX;
  let open = 0; // bit k set = gate k is open
  let load = train.load;
  let wag = train.wagons, next = 0; // wagons now (they change at stops), the next stop
  const weight = () => 1 + wag + load;
  const res = { anyMin: null, maxCoins: -1, best: null, coinCount, nodes: 0, solutions: 0, firstFull: null };
  const placed = new Map();
  const left = { ...inv };
  let swState = 0;
  const pswList = [];                                     // placed switches, their state in .st
  const pswKey = () => pswList.map((p) => p.st).join('');
  const stone = new Set();                                // stone bridges already crossed
  const stoneKey = () => (stone.size ? [...stone].sort((a, b) => a - b).join(',') : '');

  function rec(x, y, dir, got, used, seen) {
    if (res.stop || ++res.nodes > nodeLimit) return;
    const nx = x + DX[dir], ny = y + DY[dir], entry = (dir + 2) % 4;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
    const i = ny * W + nx, c = cells[i];
    if (edgeH(y * W + x, dir) !== edgeH(i, entry)) return; // off a cliff or into one
    if (WMAX && water <= 0) return; // out of water
    if (c.ch === 'B') {
      if (entry !== gs) return;
      if (load < deliver) return; // must arrive with enough crates
      if (next < stops.size) return; // must have made every stop
      const n = got.size;
      if (n === coinCount) { if (L._all) (res.all = res.all || []).push([...placed.entries()].map(([k, p]) => [k, p.type, p.o])); res.solutions++; if (res.firstFull === null) res.firstFull = res.nodes; if (RNG) res.stop = true; }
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
    if (!L.tunnels && !L.switches && Math.abs(nx - goal[0]) + Math.abs(ny - goal[1]) - 1 - nFixed > rem + 2) return;
    const newW = WMAX ? (nearTower.has(i) ? WMAX : water - 1) : 0;
    const key = i * 4 + entry + ':' + swState + pswKey() + ':' + load + ':' + open + ':' + newW + ':' + wag + ':' + next + ':' + stoneKey();
    if (seen.has(key)) return;
    seen.add(key);
    const prevW = water;
    water = newW;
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
          if (!s.lever) swState ^= bit;
          rec(nx, ny, ex, got, used, seen);
          if (!s.lever) swState ^= bit;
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
        if (g.sk !== undefined) { // switch lever: flips its switch each time (not with _noLever)
          const bit = L._noLever ? 0 : 1 << g.sk;
          swState ^= bit; rec(nx, ny, (entry + 2) % 4, got, used, seen); swState ^= bit;
          return;
        }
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
        load = Math.max(0, Math.min(wag, load + cg.delta));
        rec(nx, ny, (entry + 2) % 4, got, used, seen);
        load = before;
        return;
      }
      if (c.ch === 'H') {
        const st = stops.get(i);
        if ((entry % 2 === 0) !== st.ns) return;
        if (st.n !== next) { rec(nx, ny, (entry + 2) % 4, got, used, seen); return; } // not its turn: drive through
        const b = [wag, load];
        next++;
        if (!L._noCouple) { wag = Math.max(0, wag + st.pick - st.drop); load = Math.min(load, wag); }
        rec(nx, ny, (entry + 2) % 4, got, used, seen);
        next--; [wag, load] = b;
        return;
      }
      const p = c.fixed || placed.get(i);
      if (p && SWITCH_ORIENTS[p.type]) {
        const sw = pieceSwitch(p);
        if (entry === sw.stem) {
          const ex = p.st ? sw.b : sw.a;
          p.st ^= 1; rec(nx, ny, ex, withCoin, used, seen); p.st ^= 1;
        } else if (entry === sw.a || entry === sw.b) rec(nx, ny, sw.stem, withCoin, used, seen);
        return;
      }
      if (p) {
        if (BRIDGE_MAX[p.type] && weight() > BRIDGE_MAX[p.type]) return; // collapses
        const ex = exitFor(p, entry);
        if (ex < 0) return;
        if (p.type === 'stoneBridge' && !L._noCrumble) {
          if (stone.has(i)) return; // crumbled
          stone.add(i); rec(nx, ny, ex, withCoin, used, seen); stone.delete(i);
          return;
        }
        rec(nx, ny, ex, withCoin, used, seen);
        return;
      }
      if (!'.c~'.includes(c.ch)) return;
      const so = entry % 2 === 0 ? 0 : 1;
      const opts = [];
      if (c.ch === '~') {
        for (const b of ['woodBridge', 'steelBridge']) if (weight() <= BRIDGE_MAX[b]) opts.push([b, so, (entry + 2) % 4]);
        opts.push(['stoneBridge', so, (entry + 2) % 4]);
      } else {
        opts.push(['straight', so, (entry + 2) % 4]);
        if (left.signal) opts.push(['signal', so, (entry + 2) % 4]);
        for (const ex of [(entry + 1) % 4, (entry + 3) % 4]) {
          opts.push(['curve', ((ex + 1) % 4 === entry) ? ex : entry, ex]);
        }
        opts.push(['cross', 0, (entry + 2) % 4]);
        opts.push(...switchOpts(left, entry));
      }
      if (RNG) for (let k = opts.length - 1; k > 0; k--) { const j = Math.floor(RNG() * (k + 1)); [opts[k], opts[j]] = [opts[j], opts[k]]; }
      for (const [type, o, ex, st] of opts) {
        if (!left[type]) continue;
        const pc = { type, o };
        if (SWITCH_ORIENTS[type]) { pc.st = st; pswList.push(pc); }
        left[type]--; placed.set(i, pc);
        if (type === 'stoneBridge') stone.add(i);
        rec(nx, ny, ex, withCoin, used + 1, seen);
        stone.delete(i);
        placed.delete(i); left[type]++;
        if (SWITCH_ORIENTS[type]) pswList.pop();
      }
    } finally {
      seen.delete(key);
      water = prevW;
    }
  }
  rec(start[0], start[1], sd, new Set(), 0, new Set());
  return res;
}

// ---------- Two trains ----------
// Both trains leave at once. Mirrors simulate() in js/game.js: the train furthest behind in time
// moves on one cell at a time (so shared switches and levers act in time order), and two trains
// crash when cars of both come closer than COLLIDE_DIST at one of the check times k * COLLIDE_STEP.
// Time is in cells (1 = one cell at normal speed); slower uphill, faster downhill.
// The geometry and timing below must stay identical to js/game.js.
const CAR_GAP = 0.72, PACE_UP = 0.6, PACE_DOWN = 1.5, STALL_T = 2 * 0.4 / PACE_UP;
const FAST = 2, WAIT_T = 2;   // an express (`fast: true`) drives twice as fast; the wait at a signal
const COLLIDE_DIST = 0.55, COLLIDE_STEP = 0.04;
const opp = (d) => (d + 2) % 4;
const segLength = (s) => (s.kind === 'tunnel' ? 0.8 : s.kind === 'wait' ? 0 : s.kind !== 'normal' ? 0.5 : s.to === opp(s.from) ? 1 : Math.PI / 4);
const segPace = (s) => (s.slope > 0 ? PACE_UP : s.slope < 0 ? PACE_DOWN : 1) * (s.v || 1);
const segTime = (s) => (s.kind === 'wait' ? WAIT_T : segLength(s) / segPace(s));
const signalSegs = (x, y, from, to) => [{ x, y, from, kind: 'sigIn' }, { x, y, from, to, kind: 'wait' }, { x, y, to, kind: 'sigOut' }];
const edgePoint = (x, y, s) => ({ x: x + 0.5 + DX[s] * 0.5, y: y + 0.5 + DY[s] * 0.5 });
function segPoint(s, t) {
  const cx = s.x + 0.5, cy = s.y + 0.5;
  if (s.kind === 'tunnel') return { x: s.x + 0.5, y: s.y + 0.5, hidden: true };
  if (s.kind === 'tunnelIn') { const e = edgePoint(s.x, s.y, s.from); return { x: e.x + (cx - e.x) * t, y: e.y + (cy - e.y) * t, hidden: t > 0.8 }; }
  if (s.kind === 'tunnelOut') { const e = edgePoint(s.x, s.y, s.to); return { x: cx + (e.x - cx) * t, y: cy + (e.y - cy) * t, hidden: t < 0.2 }; }
  if (s.kind === 'start' || s.kind === 'sigOut') { const e = edgePoint(s.x, s.y, s.to); return { x: cx + (e.x - cx) * t, y: cy + (e.y - cy) * t }; }
  if (s.kind === 'wait') return { x: cx, y: cy };
  if (s.kind === 'goal' || s.kind === 'sigIn') { const e = edgePoint(s.x, s.y, s.from); return { x: e.x + (cx - e.x) * t, y: e.y + (cy - e.y) * t }; }
  const a = edgePoint(s.x, s.y, s.from), b = edgePoint(s.x, s.y, s.to);
  if (s.to === opp(s.from)) return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  const kx = cx + 0.5 * (DX[s.from] + DX[s.to]), ky = cy + 0.5 * (DY[s.from] + DY[s.to]);
  const a0 = Math.atan2(a.y - ky, a.x - kx);
  let d = Math.atan2(b.y - ky, b.x - kx) - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const ang = a0 + d * t;
  return { x: kx + 0.5 * Math.cos(ang), y: ky + 0.5 * Math.sin(ang) };
}
function lastAtOrBelow(arr, v, n = arr.length) {
  let lo = 0, hi = n - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m] <= v) lo = m; else hi = m - 1; }
  return lo;
}
// p: { segs, times, cum, t (time at the end of the last segment), sx, sy, sd, wagons }
function distAt(p, t) {
  const n = p.segs.length;
  if (t >= p.t) return p.cum[n];
  if (t <= p.times[0]) return 0; // still waiting to leave (delay)
  const i = lastAtOrBelow(p.times, t, n), s = p.segs[i];
  return Math.min(p.cum[i + 1], p.cum[i] + (t - p.times[i]) * segPace(s));
}
function posAt(p, d) {
  const n = p.segs.length;
  if (d <= 0) return { x: p.sx + 0.5 + DX[p.sd] * d, y: p.sy + 0.5 + DY[p.sd] * d };
  if (d >= p.cum[n]) return segPoint(p.segs[n - 1], 1);
  const i = Math.min(n - 1, lastAtOrBelow(p.cum, d, n + 1));
  const len = segLength(p.segs[i]);
  return segPoint(p.segs[i], len ? (d - p.cum[i]) / len : 0);
}
function carsAt(p, t) {
  const d = distAt(p, t), out = [];
  for (let k = 0, n = wagonsAt(p, t); k <= n; k++) { const q = posAt(p, d - CAR_GAP * k); if (!q.hidden) out.push(q); }
  return out;
}
// Wagons of a train at time t (they change when it halts at a stop): p.wev = [{ t, wagons }]
function wagonsAt(p, t) {
  let n = p.wagons;
  if (p.wev) for (const e of p.wev) if (t >= e.t) n = e.wagons;
  return n;
}

// Where the zebras of a herd are at time t (the first one leads)
function herdCars(h, t) {
  const out = [], n = h.segs.length;
  for (let k = 0; k < h.len; k++) {
    let d = (h.d0 + t * h.v - CAR_GAP * k) % h.lap;
    if (d < 0) d += h.lap;
    const i = Math.min(n - 1, lastAtOrBelow(h.cum, d, n + 1));
    out.push(segPoint(h.segs[i], (d - h.cum[i]) / segLength(h.segs[i])));
  }
  return out;
}

function solveMulti(L, inv, nodeLimit) {
  const { H, W, cells, coinCount, portals, switches, gates, levers, cargo, ramps, climbMax, edgeH, trains, nFixed, herd, nearTower, stops } = setup(L, inv);
  if (L._noWater) trains.forEach((td) => { td.water = 0; });
  const noCollide = !!L._noCollide;
  const goalOf = new Map(trains.map((td, k) => [td.goal[1] * W + td.goal[0], k])); // goal cell -> train
  const res = { anyMin: null, maxCoins: -1, best: null, coinCount, nodes: 0, solutions: 0, firstFull: null, gaps: [] };
  const placed = new Map();
  const left = { ...inv };
  const got = new Set();
  let sw = 0, open = 0;
  const pswList = [];                                     // placed switches, their state in .st
  const pswKey = () => pswList.map((p) => p.st).join('');
  const stone = new Set();                                // stone bridges already crossed (by any train)
  const stoneKey = () => (stone.size ? [...stone].sort((a, b) => a - b).join(',') : '');
  const T = trains.map((td, i) => ({ i, td, x: td.start[0], y: td.start[1], dir: td.sd, load: td.load, t: td.delay + 0.5 / td.speed,
    segs: [{ x: td.start[0], y: td.start[1], from: opp(td.sd), to: td.sd, kind: 'start', v: td.speed }], times: [td.delay], cum: [0, 0.5],
    sx: td.start[0], sy: td.start[1], sd: td.sd, wagons: td.wagons, done: false, seen: new Set(), water: td.water,
    w: td.wagons, next: 0, wev: [] }));
  // Exhaustive search only (not the random blind runs, so blind steps stay comparable with the
  // other levels): a lower bound on the new pieces each train still needs. A 0-1 breadth-first
  // search from its goal over the board, ignoring directions: a free cell costs one piece (water
  // only while bridges are left, land only while land pieces are left), fixed track, special
  // cells and placed pieces cost nothing, tunnel portals lead to their pair. It only cuts off
  // branches that cannot reach the goal, so the solutions found are the same.
  const deep = !RNG && (!!L.tunnels || !!L.train3 || !!L._deep);
  const nbrs = cells.map((_, i) => {
    const x = i % W, y = Math.floor(i / W), out = [];
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) out.push(ny * W + nx);
    }
    if (portals.has(i)) { const [tx, ty] = portals.get(i).to; out.push(ty * W + tx); }
    return out;
  });
  const dist = trains.map(() => new Int32Array(H * W));
  const dq = new Int32Array(H * W * 4);
  function goalDistances(ti) {
    const d = dist[ti], goalCell = trains[ti].goal[1] * W + trains[ti].goal[0];
    const bridges = (left.woodBridge || 0) + (left.steelBridge || 0) + (left.stoneBridge || 0);
    const land = (left.straight || 0) + (left.curve || 0) + (left.cross || 0) + (left.signal || 0) + (left.ySwitch || 0) + (left.sideSwitch || 0);
    const cost = (i) => {
      const ch = cells[i].ch;
      if (cells[i].fixed || placed.has(i) || 'OYGKLRH'.includes(ch)) return 0;
      if (ch === '~') return bridges > 0 ? 1 : -1;
      if ('.czZ'.includes(ch)) return land > 0 ? 1 : -1;
      return -1; // rock, tree, stations
    };
    d.fill(1e9); d[goalCell] = 0;
    let head = H * W * 2, tail = head;
    dq[tail++] = goalCell;
    while (head < tail) {
      const u = dq[head++];
      for (const n of nbrs[u]) {
        const c = cost(n);
        if (c < 0) continue;
        const nd = d[u] + c;
        if (nd < d[n]) { d[n] = nd; if (c === 0) dq[--head] = n; else dq[tail++] = n; }
      }
    }
  }
  const push = (tr, s) => { if (tr.td.speed !== 1) s = { ...s, v: tr.td.speed }; tr.times.push(tr.t); tr.segs.push(s); tr.cum.push(tr.cum[tr.cum.length - 1] + segLength(s)); tr.t += segTime(s); };
  const pop = (tr, n, t) => { for (let k = 0; k < n; k++) { tr.segs.pop(); tr.times.pop(); tr.cum.pop(); } tr.t = t; };

  // Checks the times k * COLLIDE_STEP from sample k0 up to time `until`. Returns the next sample
  // to check and the smallest distance seen between cars of different trains, or null on a crash.
  function check(k0, until, gap, at) {
    let k = k0;
    for (; k * COLLIDE_STEP <= until; k++) {
      const t = k * COLLIDE_STEP;
      const cars = T.map((p) => carsAt(p, t));
      if (herd) {
        const zs = herdCars(herd, t);
        for (const cs of cars) for (const ca of cs) for (const z of zs) if (Math.hypot(ca.x - z.x, ca.y - z.y) < COLLIDE_DIST) return null;
      }
      for (let a = 0; a < T.length; a++) for (let b = a + 1; b < T.length; b++) {
        for (const ca of cars[a]) for (const cb of cars[b]) {
          const d = Math.hypot(ca.x - cb.x, ca.y - cb.y);
          if (d < COLLIDE_DIST && !noCollide) return null;
          if (d < gap) { gap = d; at = { t: +t.toFixed(2), x: +((ca.x + cb.x) / 2).toFixed(2), y: +((ca.y + cb.y) / 2).toFixed(2) }; }
        }
      }
    }
    return { k, gap, at };
  }

  function rec(k0, gap, gapAt) {
    if (res.stop || ++res.nodes > nodeLimit) return;
    let tr = null;
    for (const o of T) if (!o.done && (!tr || o.t < tr.t)) tr = o;
    if (!tr) {
      // Both trains are at their goals: the run ends when the last one stops
      const c = check(k0, Math.max(...T.map((o) => o.t)), gap, gapAt);
      if (!c) return;
      const n = got.size, used = placed.size;
      if (n === coinCount) {
        if (L._all) (res.all = res.all || []).push([...placed.entries()].map(([k, p]) => [k, p.type, p.o]));
        res.solutions++; res.gaps.push(c.gap);
        if (res.firstFull === null) res.firstFull = res.nodes;
        if (RNG) res.stop = true;
      }
      if (res.anyMin === null || used < res.anyMin) res.anyMin = used;
      if (n > res.maxCoins || (n === res.maxCoins && used < res.best.used)) {
        const counts = {};
        for (const p of placed.values()) counts[p.type] = (counts[p.type] || 0) + 1;
        res.maxCoins = n;
        const visited = new Set(T.flatMap((o) => o.segs.map((s) => s.y * W + s.x)));
        res.best = { used, counts, gap: c.gap, gapAt: c.at, visited: [...visited], placed: [...placed.entries()].map(([k, p]) => [k, p.type, p.o]) };
      }
      return;
    }
    // Everything before tr.t is known for both trains
    const c = check(k0, tr.t, gap, gapAt);
    if (!c) return;
    const { x, y, dir, td } = tr;
    const nx = x + DX[dir], ny = y + DY[dir], entry = opp(dir);
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
    const i = ny * W + nx, cell = cells[i];
    if (edgeH(y * W + x, dir) !== edgeH(i, entry)) return;
    const weight = 1 + tr.w + tr.load;
    // Drive segments, then go on (and undo afterwards)
    const go = (segsIn, ox, oy, odir) => {
      const save = { x: tr.x, y: tr.y, dir: tr.dir, t: tr.t };
      for (const s of segsIn) push(tr, s);
      tr.x = ox; tr.y = oy; tr.dir = odir;
      rec(c.k, c.gap, c.at);
      tr.x = save.x; tr.y = save.y; tr.dir = save.dir;
      pop(tr, segsIn.length, save.t);
    };
    if (td.water && tr.water <= 0) return; // out of water
    if (goalOf.has(i)) {
      if (goalOf.get(i) !== tr.i || entry !== td.gs || tr.load < td.deliver) return;
      if (tr.i === 0 && tr.next < stops.size) return; // must have made every stop
      const t0 = tr.t;
      push(tr, { x: nx, y: ny, from: entry, to: opp(entry), kind: 'goal' });
      tr.done = true;
      rec(c.k, c.gap, c.at);
      tr.done = false;
      pop(tr, 1, t0);
      return;
    }
    if ('AaBbde'.includes(cell.ch)) return; // a station that is not this train's goal
    const rem = PIECE_KEYS.reduce((n, k) => n + (left[k] || 0), 0);
    if (!L.tunnels && !L.switches) {
      for (const o of T) {
        if (o.done) continue;
        // (another train may be one cell further on than where it stands now)
        const md = o === tr ? Math.abs(nx - o.td.goal[0]) + Math.abs(ny - o.td.goal[1]) :
          Math.abs(o.x - o.td.goal[0]) + Math.abs(o.y - o.td.goal[1]) - 1;
        // (a train may also drive on pieces the other trains have placed)
        if (md - 1 - nFixed - (RNG ? 0 : placed.size) > rem + 2) return;
      }
    }
    if (deep) {
      for (const o of T) {
        if (o.done) continue;
        const j = o === tr ? i : (o.y + DY[o.dir]) * W + o.x + DX[o.dir];
        if (o !== tr && (o.x + DX[o.dir] < 0 || o.y + DY[o.dir] < 0 || o.x + DX[o.dir] >= W || o.y + DY[o.dir] >= H)) continue;
        goalDistances(o.i);
        if (dist[o.i][j] > rem) return;
      }
    }
    const newW = td.water ? (nearTower.has(i) ? td.water : tr.water - 1) : 0;
    const key = i * 4 + entry + ':' + sw + pswKey() + ':' + tr.load + ':' + open + ':' + newW + ':' + tr.w + ':' + tr.next + ':' + stoneKey();
    if (tr.seen.has(key)) return;
    tr.seen.add(key);
    const prevW = tr.water;
    tr.water = newW;
    const coinNew = cell.ch === 'c' && !got.has(i);
    if (coinNew) got.add(i);
    const straight = { x: nx, y: ny, from: entry, to: opp(entry), kind: 'normal' };
    try {
      if (cell.ch === 'O') {
        const p = portals.get(i);
        if (entry !== p.side) return;
        const [tx, ty] = p.to;
        go([{ x: nx, y: ny, from: entry, kind: 'tunnelIn' }, { x: tx, y: ty, kind: 'tunnel' }, { x: tx, y: ty, to: p.outDir, kind: 'tunnelOut' }], tx, ty, p.outDir);
        return;
      }
      if (cell.ch === 'Y') {
        const s = switches.get(i);
        if (entry === s.stem) {
          const bit = 1 << s.k;
          const ex = (sw & bit) ? s.b : s.a;
          if (!s.lever) sw ^= bit;
          go([{ x: nx, y: ny, from: entry, to: ex, kind: 'normal' }], nx, ny, ex);
          if (!s.lever) sw ^= bit;
        } else if (entry === s.a || entry === s.b) {
          go([{ x: nx, y: ny, from: entry, to: s.stem, kind: 'normal' }], nx, ny, s.stem);
        }
        return;
      }
      if (cell.ch === 'G') {
        const g = gates.get(i);
        if ((entry % 2 === 0) !== g.ns || !(open & (1 << g.k))) return;
        go([straight], nx, ny, opp(entry));
        return;
      }
      if (cell.ch === 'K') {
        const g = levers.get(i);
        if ((entry % 2 === 0) !== g.ns) return;
        if (g.sk !== undefined) {
          const bit = L._noLever ? 0 : 1 << g.sk;
          sw ^= bit; go([straight], nx, ny, opp(entry)); sw ^= bit;
          return;
        }
        const before = open;
        open |= 1 << g.k;
        go([straight], nx, ny, opp(entry));
        open = before;
        return;
      }
      if (cell.ch === 'R') {
        const up = ramps.get(i);
        if (entry % 2 !== up % 2) return;
        const climbing = entry === opp(up);
        if (climbing && weight > climbMax) return;
        go([{ ...straight, slope: climbing ? 1 : -1 }], nx, ny, opp(entry));
        return;
      }
      if (cell.ch === 'L') {
        const cg = cargo.get(i);
        if ((entry % 2 === 0) !== cg.ns) return;
        const before = tr.load;
        tr.load = Math.max(0, Math.min(tr.w, tr.load + cg.delta));
        go([straight], nx, ny, opp(entry));
        tr.load = before;
        return;
      }
      if (cell.ch === 'H') {
        const st = stops.get(i);
        if ((entry % 2 === 0) !== st.ns) return;
        if (tr.i !== 0 || st.n !== tr.next) { go([straight], nx, ny, opp(entry)); return; } // drives through
        // The halt: in to the middle, wait, out (like a signal); the wagons change as the wait starts
        const b = [tr.w, tr.load], segs = signalSegs(nx, ny, entry, opp(entry));
        tr.next++;
        if (!L._noCouple) { tr.w = Math.max(0, tr.w + st.pick - st.drop); tr.load = Math.min(tr.load, tr.w); }
        tr.wev.push({ t: tr.t + segTime(td.speed !== 1 ? { ...segs[0], v: td.speed } : segs[0]), wagons: tr.w });
        go(segs, nx, ny, opp(entry));
        tr.wev.pop(); tr.next--; [tr.w, tr.load] = b;
        return;
      }
      const p = cells[i].fixed || placed.get(i);
      if (p && SWITCH_ORIENTS[p.type]) {
        const s = pieceSwitch(p);
        if (entry === s.stem) {
          const ex = p.st ? s.b : s.a;
          p.st ^= 1; go([{ x: nx, y: ny, from: entry, to: ex, kind: 'normal' }], nx, ny, ex); p.st ^= 1;
        } else if (entry === s.a || entry === s.b) go([{ x: nx, y: ny, from: entry, to: s.stem, kind: 'normal' }], nx, ny, s.stem);
        return;
      }
      if (p) {
        if (BRIDGE_MAX[p.type] && weight > BRIDGE_MAX[p.type]) return;
        const ex = exitFor(p, entry);
        if (ex >= 0 && p.type === 'stoneBridge' && !L._noCrumble) {
          // (trains move in time order, so the first one here is the one that crosses)
          if (stone.has(i)) return;
          stone.add(i); go([{ x: nx, y: ny, from: entry, to: ex, kind: 'normal' }], nx, ny, ex); stone.delete(i);
          return;
        }
        if (ex >= 0) go(p.type === 'signal' ? signalSegs(nx, ny, entry, ex) : [{ x: nx, y: ny, from: entry, to: ex, kind: 'normal' }], nx, ny, ex);
        return;
      }
      if (!'.c~zZ'.includes(cell.ch)) return;
      const so = entry % 2 === 0 ? 0 : 1;
      const opts = [];
      if (cell.ch === '~') {
        for (const b of ['woodBridge', 'steelBridge']) if (weight <= BRIDGE_MAX[b]) opts.push([b, so, opp(entry)]);
        opts.push(['stoneBridge', so, opp(entry)]);
      } else {
        opts.push(['straight', so, opp(entry)]);
        if (left.signal) opts.push(['signal', so, opp(entry)]);
        for (const ex of [(entry + 1) % 4, (entry + 3) % 4]) opts.push(['curve', ((ex + 1) % 4 === entry) ? ex : entry, ex]);
        opts.push(['cross', 0, opp(entry)]);
        opts.push(...switchOpts(left, entry));
      }
      if (RNG) for (let k = opts.length - 1; k > 0; k--) { const j = Math.floor(RNG() * (k + 1)); [opts[k], opts[j]] = [opts[j], opts[k]]; }
      for (const [type, o, ex, st] of opts) {
        if (!left[type]) continue;
        const pc = { type, o };
        if (SWITCH_ORIENTS[type]) { pc.st = st; pswList.push(pc); }
        left[type]--; placed.set(i, pc);
        if (type === 'stoneBridge') stone.add(i);
        go(type === 'signal' ? signalSegs(nx, ny, entry, ex) : [{ x: nx, y: ny, from: entry, to: ex, kind: 'normal' }], nx, ny, ex);
        stone.delete(i);
        placed.delete(i); left[type]++;
        if (SWITCH_ORIENTS[type]) pswList.pop();
      }
    } finally {
      tr.seen.delete(key);
      tr.water = prevW;
      if (coinNew) got.delete(i);
    }
  }
  rec(0, Infinity, null);
  return res;
}

module.exports = { solve, setRng: (r) => { RNG = r; } };
if (!MAIN) return;

if (JSON_OUT) {
  console.log(JSON.stringify(LEVELS.map((L) => { const r = solve(L, L.inv); return r.best ? r.best.placed : null; })));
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
    const swLever = (x, y) => (L.switches || []).find((s) => s.lever && s.lever[0] === x && s.lever[1] === y);
    const plain = { ...L, map: L.map.map((r, y) => [...r.replace(/[OY]/g, '#')].map((ch, x) => (swLever(x, y) ? (swLever(x, y).leverAxis === 'NS' ? '|' : '-') : ch)).join('')),
      tunnels: undefined, switches: undefined };
    const r2 = solve(plain, { ...L.inv, straight: L.inv.straight + 4, curve: L.inv.curve + 4 }, 5e6);
    extra += ` | without tunnels/switches: ${r2.anyMin === null ? 'unsolvable' : r2.maxCoins + ' coins'}`;
    const r3 = solve(L, { ...L.inv, cross: 0, straight: L.inv.straight + 2, curve: L.inv.curve + 2 }, 5e6);
    extra += ` | without crossing: ${r3.anyMin === null ? 'unsolvable' : r3.maxCoins + ' coins'}`;
  }
  if (L.gates) {
    // Diagnostics: do the gates matter? Gates and levers become plain track (always open).
    const free = { ...L, gates: undefined, map: L.map.map((row, y) => [...row].map((ch, x) => {
      if (ch !== 'G' && ch !== 'K') return ch;
      if (ch === 'K' && !L.gates.some((q) => q.lever[0] === x && q.lever[1] === y)) return ch;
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
  if (L.stops) {
    // Diagnostics: do the stops matter? Stops as plain track (no halts, nothing to couple):
    const plainStops = { ...L, stops: undefined, map: L.map.map((row, y) => [...row].map((ch, x) => {
      if (ch !== 'H') return ch;
      return L.stops.find((st) => st.at[0] === x && st.at[1] === y).axis === 'NS' ? '|' : '-';
    }).join('')) };
    const r12 = solve(plainStops, L.inv, 5e6);
    extra += ` | solutions ${r.solutions} | no stops: ${r12.anyMin === null ? 'unsolvable' : r12.maxCoins + ' coins, ' + r12.solutions + ' solutions'}`;
    if (L.stops.some((st) => st.pick || st.drop)) {
      const r13 = solve({ ...L, _noCouple: true }, L.inv, 5e6);
      extra += ` | no coupling: ${r13.anyMin === null ? 'unsolvable' : r13.maxCoins + ' coins, ' + r13.solutions + ' solutions'}`;
    }
  }
  if (L.inv.stoneBridge) {
    // Diagnostics: does the crumbling matter? If stone bridges held, would there be more
    // solutions, or would one bridge fewer (and a few more rails) do?
    const r14 = solve({ ...L, _noCrumble: true }, L.inv, 5e6);
    const r15 = solve({ ...L, _noCrumble: true }, { ...L.inv, stoneBridge: L.inv.stoneBridge - 1, straight: (L.inv.straight || 0) + 3, curve: (L.inv.curve || 0) + 3 }, 5e6);
    extra += ` | solutions ${r.solutions}, bridges hold: ${r14.anyMin === null ? 'unsolvable' : r14.maxCoins + ' coins, ' + r14.solutions + ' solutions'}` +
      `, hold with one fewer: ${r15.anyMin === null ? 'unsolvable' : r15.maxCoins + ' coins'}`;
  }
  if (L.ramps) {
    // Diagnostics: does the climb limit matter? Without it, does the level get more solutions?
    const r6 = solve({ ...L, _climbMax: 99 }, L.inv, 5e6);
    extra += ` | solutions ${r.solutions}, no climb limit: ${r6.anyMin === null ? 'unsolvable' : r6.maxCoins + ' coins, ' + r6.solutions + ' solutions'}`;
  }
  if (L.train2) {
    // Diagnostics: do the crashes matter? How close do the trains come in the best solution?
    const r7 = solve({ ...L, _noCollide: true }, L.inv, 5e6);
    extra += ` | solutions ${r.solutions}, closest ${r.best ? r.best.gap.toFixed(2) : '-'}` +
      ` | trains never crash: ${r7.anyMin === null ? 'unsolvable' : r7.maxCoins + ' coins, ' + r7.solutions + ' solutions'}`;
  }
  const fastTrains = [L.train, L.train2, L.train3].filter((t) => t && t.fast);
  if (fastTrains.length) {
    // Diagnostics: does the express speed matter? All trains at normal speed:
    const slow = (t) => t && { ...t, fast: false };
    const r8 = solve({ ...L, train: slow(L.train), train2: slow(L.train2), train3: slow(L.train3) }, L.inv, 5e6);
    extra += ` | no express: ${r8.anyMin === null ? 'unsolvable' : r8.maxCoins + ' coins, ' + r8.solutions + ' solutions'}`;
  }
  if (L.inv.signal) {
    // Diagnostics: are the waits needed? Signals become plain straights:
    const inv2 = { ...L.inv, straight: (L.inv.straight || 0) + L.inv.signal, signal: 0 };
    const r9 = solve(L, inv2, 5e6);
    extra += ` | signals as straights: ${r9.anyMin === null ? 'unsolvable' : r9.maxCoins + ' coins, ' + r9.solutions + ' solutions'}`;
  }
  const nsw = (L.inv.ySwitch || 0) + (L.inv.sideSwitch || 0);
  if (nsw) {
    // Diagnostics: are the switches the player places needed? They become plain straights:
    const inv3 = { ...L.inv, straight: (L.inv.straight || 0) + nsw, ySwitch: 0, sideSwitch: 0 };
    const r10 = solve(L, inv3, 5e6);
    extra += ` | switches as straights: ${r10.anyMin === null ? 'unsolvable' : r10.maxCoins + ' coins, ' + r10.solutions + ' solutions'}`;
  }
  if (L.herd) {
    // Diagnostics: do the zebras matter? Without them (the trail is plain grass):
    const r11 = solve({ ...L, herd: undefined, map: L.map.map((row) => row.replace(/[zZ]/g, '.')) }, L.inv, 5e6);
    extra += ` | solutions ${r.solutions} | no zebras: ${r11.anyMin === null ? 'unsolvable' : r11.maxCoins + ' coins, ' + r11.solutions + ' solutions'}`;
  }
  if ([L.train, L.train2, L.train3].some((t) => t && t.water)) {
    // Diagnostics: does the water matter? Unlimited water:
    const r14 = solve({ ...L, _noWater: true }, L.inv, 5e6);
    extra += ` | solutions ${r.solutions} | no water limit: ${r14.anyMin === null ? 'unsolvable' : r14.maxCoins + ' coins, ' + r14.solutions + ' solutions'}`;
  }
  if ((L.switches || []).some((s) => s.lever)) {
    // Diagnostics: are the switch levers needed? Passing a lever does nothing:
    const r13 = solve({ ...L, _noLever: true }, L.inv, 5e6);
    extra += ` | solutions ${r.solutions} | levers do nothing: ${r13.anyMin === null ? 'unsolvable' : r13.maxCoins + ' coins, ' + r13.solutions + ' solutions'}`;
  }
  if ([L.train, L.train2, L.train3].some((t) => t && t.delay)) {
    // Diagnostics: does the late departure matter? Every train leaves at once:
    const now = (t) => t && { ...t, delay: 0 };
    const r12 = solve({ ...L, train: now(L.train), train2: now(L.train2), train3: now(L.train3) }, L.inv, 5e6);
    extra += ` | no late departure: ${r12.anyMin === null ? 'unsolvable' : r12.maxCoins + ' coins, ' + r12.solutions + ' solutions'}`;
  }
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${k + 1}. ${L.name}: coins ${r.maxCoins}/${r.coinCount}, pieces ${r.best ? r.best.used : '-'} ${counts}${r.nodes > 3e7 ? ' (search limit hit)' : ''}${extra}`);
});
process.exit(ok ? 0 : 1);
