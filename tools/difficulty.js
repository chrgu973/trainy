// Difficulty measure calibrated against a player's ratings (see docs/human-tester.md):
//   score = log10(blind) / 1.44 + pieces / 7.1 + 1.5 * min(2, decoys)
// blind   median, over 15 random search orders, of the solver steps until the first route with
//         all coins ("blind steps": how long a search without insight takes)
// pieces  pieces in the solution
// decoys  plausible tunnel pairs, switches, load stations or gates the solution never uses
// Player's ratings so far: score about 4-8 = 3, 9-10 = 4, 11-11.5 = 3.5 (no level has reached 5).
// It overrates visible rules (hills: 3.95 and 5.94 got 1 and 1.5) and underrates order and timing
// between two trains (Vem först? 6.15 got 4, Turordning 8.68 got 3.5).
// Usage: node tools/difficulty.js [path/to/levels.js] [level numbers or ids, e.g. 12,labyrinten]
// Large levels can take minutes each.
const path = require('path');
const { solve, setRng } = require('./verify-levels.js');
const { parse, oddMoves } = require('./human-tester.js');

function multiDecoys(L, visited) {
  const W = L.map[0].length, seen = new Set(visited);
  let n = 0;
  L.map.forEach((row, y) => [...row].forEach((ch, x) => { if ('YOLGKR'.includes(ch) && !seen.has(y * W + x)) n++; }));
  return n;
}

function measure(L, runs = 15, cap = 2e7) {
  const t = [];
  for (let k = 1; k <= runs; k++) {
    let s = k * 7919;
    setRng(() => (s = (s * 16807) % 2147483647) / 2147483647);
    const r = solve(L, L.inv, cap);
    t.push(r.firstFull ?? cap);
  }
  setRng(null);
  t.sort((a, b) => a - b);
  const blind = t[Math.floor(runs / 2)];
  const real = solve(L, L.inv);
  if (!real.best || real.maxCoins !== real.coinCount) return { error: 'not solvable with all coins' };
  // Two trains: the human tester drives one train only, so count the tunnels, switches, load
  // stations, gates and ramps that neither train uses
  // (and a zebra herd: the human tester has no timing, so it uses the same count)
  const decoys = L.train2 || L.herd ? multiDecoys(L, real.best.visited) : oddMoves(parse(L), real.best.placed).decoy;
  const pieces = real.best.used;
  const score = Math.log10(Math.max(1, blind)) / 1.44 + pieces / 7.1 + 1.5 * Math.min(2, decoys);
  return { blind, pieces, decoys, solutions: real.solutions, score };
}

if (require.main === module) {
  const LEVELS = require(path.resolve(process.argv[2] || 'js/levels.js'));
  const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
  LEVELS.forEach((L, k) => {
    if (ONLY && !ONLY.includes(String(k + 1)) && !ONLY.includes(L.id)) return;
    const r = measure(L);
    if (r.error) { console.log(`${k + 1}. ${L.name}: ${r.error}`); return; }
    console.log(`${String(k + 1).padStart(2)}. ${L.name.padEnd(18)} score ${r.score.toFixed(2).padStart(5)} | blind ${r.blind}, ` +
      `pieces ${r.pieces}, decoys ${r.decoys}, solutions ${r.solutions}`);
  });
}

module.exports = { measure };
