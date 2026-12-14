'use strict';
// Level editor: players draw their own levels, test them, play them and share them by link.
// Uses the game's own board, drawing and simulation (js/game.js), so a player-made level
// looks and plays exactly like a built-in one.
//
// How a level gets its pieces: the maker solves their own map once with unlimited pieces
// and must take every coin (3 stars). The pieces the train drove over become the level's
// `inv` (the same rule as the built-in levels: inventory = exactly the pieces of a solution).
// Any change to the map after that clears `inv`, so the level has to be tested again.
//
// Saving: the editor works on a copy. Only "Spara" puts it into "Mina banor", and Spara is
// locked until the copy has been tested with all coins, so every saved level is solvable.
//
// Own levels live in their own localStorage key and never give coins or stars in
// the main save (otherwise a level full of coins would be free coins).

const MY_KEY = 'tagbanan-egna-v1';
const ED_MIN = { cols: 4, rows: 3 }, ED_MAX = { cols: 12, rows: 9 };
const MAX_TUNNELS = 4, MAX_SWITCHES = 6, MAX_CARGO = 6, MAX_GATES = 4, MAX_WAGONS = 4, MAX_RAMPS = 6;
const SIDES = ['N', 'E', 'S', 'W'];
const TRACK_CYCLE = ['-', '|', '1', '2', '3', '4', '+']; // locked track shapes, in tap order
const ED_CHARS = /^[.#T~cABOYLGKR\-|+1234]+$/;
// Switch shapes in tap order: for each stem (the side a train comes in from to be sent on),
// straight on + left, straight on + right, left + right, each both ways round
// (a = the branch the train takes first).
const SW_CYCLE = (() => {
  const list = [];
  for (const stem of ['W', 'N', 'E', 'S']) {
    const d = DIR[stem], o = SIDES[opp(d)], l = SIDES[(d + 1) % 4], r = SIDES[(d + 3) % 4];
    for (const [a, b] of [[o, l], [l, o], [o, r], [r, o], [l, r], [r, l]]) list.push([stem, a, b]);
  }
  return list;
})();
const CARGO_CYCLE = [['load', 'EW'], ['load', 'NS'], ['unload', 'EW'], ['unload', 'NS']];

const ED_TOOLS = [
  { id: 'grass', name: 'Gräs', hint: 'Gräs suddar bort det som står på rutan.' },
  { id: 'rock', name: 'Sten', hint: 'Stenar stoppar tåget. Dra för att rita flera.' },
  { id: 'tree', name: 'Träd', hint: 'Träd stoppar tåget. Dra för att rita flera.' },
  { id: 'water', name: 'Vatten', hint: 'På vatten kan man bara bygga broar.' },
  { id: 'high', name: 'Högland', hint: 'Högland ligger högre upp. Tåget kommer bara upp och ner i en backe. Dra för att rita, tryck igen för att ta bort.' },
  { id: 'ramp', name: 'Backe', hint: `En backe leder från lågt land upp på högland. Ett tåg som väger mer än ${CLIMB_MAX} orkar inte uppför. Tryck igen för att vrida.` },
  { id: 'coin', name: 'Mynt', hint: 'Tryck på ett mynt igen för att ta bort det.' },
  { id: 'start', name: 'Start', hint: 'Tåget startar här. Tryck på starten igen för att vrida den.' },
  { id: 'goal', name: 'Mål', hint: 'Pilen visar varifrån tåget ska komma. Tryck igen för att vrida.' },
  { id: 'tunnel', name: 'Tunnel', hint: 'Lägg två öppningar: tåget åker in i den ena och ut ur den andra. Tryck igen för att vrida.' },
  { id: 'track', name: 'Grått spår', hint: 'Grått spår kan ingen flytta. Tryck igen för att byta form.' },
  { id: 'switch', name: 'Växel', hint: 'En växel skickar tåget åt olika håll varannan gång. Den gula pilen visar vart tåget åker först. Tryck igen för att vrida eller byta.' },
  { id: 'gate', name: 'Bom', hint: 'Lägg en bom och sedan dess spak. Bommen är stängd tills tåget har kört förbi spaken. Tryck igen för att vrida.' },
  { id: 'cargo', name: 'Lastplats', hint: 'Grön (+1) lastar på en låda, orange (−1) lastar av en. Tryck igen för att vrida eller byta.' },
];
const TERRAIN_CH = { grass: '.', rock: '#', tree: 'T', water: '~' };

let myLevels = loadMyLevels();
let draft = null;          // working copy of the level being edited (not in myLevels until saved)
let unsaved = false;       // the working copy has changes that are not saved
let edTool = 'rock';
let testPlaced = null;     // pieces the maker laid while testing, kept when going back to edit
let edDrag = null;         // { id, idx } while painting by dragging

// ---------- Storage ----------
function loadMyLevels() {
  try {
    const list = JSON.parse(localStorage.getItem(MY_KEY));
    if (Array.isArray(list)) return list.filter((lv) => lv && Array.isArray(lv.map) && lv.map.length).map(normLevel);
  } catch (e) { /* ignore */ }
  return [];
}
// Fill in the parts that older saved levels (and short share links) do not have
function normLevel(lv) {
  lv.tunnels = lv.tunnels || [];
  lv.switches = lv.switches || [];
  lv.cargo = lv.cargo || [];
  lv.gates = lv.gates || [];
  lv.high = lv.high || null;     // rows of '.' (low) and '^' (high), or null when all is low
  lv.ramps = lv.ramps || [];
  lv.train = { wagons: 2, load: 0, ...(lv.train || {}) };
  lv.deliver = lv.deliver || 0;
  return lv;
}
function saveMyLevels() {
  try { localStorage.setItem(MY_KEY, JSON.stringify(myLevels)); } catch (e) { /* ignore */ }
}

// ---------- Level definitions for the game ----------
// While editing: half-built tunnels included, no pieces.
const editDef = (lv) => ({ id: lv.id, name: lv.name, map: lv.map, start: lv.start, goal: lv.goal, tunnels: lv.tunnels,
  switches: lv.switches, cargo: lv.cargo, gates: lv.gates, train: lv.train, deliver: lv.deliver,
  high: lv.high, ramps: lv.ramps, inv: {} });
const playDef = (lv, inv) => ({ ...editDef(lv), tunnels: lv.tunnels.filter((t) => t.length === 2), inv });

const chAt = (lv, x, y) => lv.map[y][x];
const inMap = (lv, x, y) => x >= 0 && y >= 0 && y < lv.map.length && x < lv.map[0].length;
function setCh(lv, x, y, ch) {
  const row = lv.map[y];
  lv.map[y] = row.slice(0, x) + ch + row.slice(x + 1);
}
const isAt = (p, x, y) => p && p[0] === x && p[1] === y;
const isHighAt = (lv, x, y) => !!(lv.high && lv.high[y][x] === '^');
function setHigh(lv, x, y, on) {
  if (!lv.high) lv.high = lv.map.map((row) => '.'.repeat(row.length));
  const row = lv.high[y];
  lv.high[y] = row.slice(0, x) + (on ? '^' : '.') + row.slice(x + 1);
  if (!lv.high.some((r) => r.includes('^'))) lv.high = null;
}
// Directions a ramp on this cell can climb: high ground above it, low ground at its foot
function rampUps(lv, x, y) {
  return SIDES.filter((d) => {
    const tx = x + DX[DIR[d]], ty = y + DY[DIR[d]], fx = x - DX[DIR[d]], fy = y - DY[DIR[d]];
    return inMap(lv, tx, ty) && inMap(lv, fx, fy) && isHighAt(lv, tx, ty) && !isHighAt(lv, fx, fy) &&
      chAt(lv, tx, ty) !== 'R' && chAt(lv, fx, fy) !== 'R';
  });
}
const findCh = (lv, ch) => {
  for (let y = 0; y < lv.map.length; y++) { const x = lv.map[y].indexOf(ch); if (x >= 0) return [x, y]; }
  return null;
};

// Directions from a cell that lead to another cell on the map (never point a station off the map)
function openSides(lv, x, y, order) {
  return order.filter((d) => inMap(lv, x + DX[DIR[d]], y + DY[DIR[d]]));
}
function nextSide(lv, x, y, cur) {
  const ok = openSides(lv, x, y, SIDES);
  if (!ok.length) return cur;
  const k = ok.indexOf(cur);
  return ok[(k + 1) % ok.length];
}

// ---------- Editing ----------
function newLevelName() {
  let n = myLevels.length + 1;
  while (myLevels.some((lv) => lv.name === `Min bana ${n}`)) n++;
  return `Min bana ${n}`;
}

function newDraft() {
  const cols = 8, rows = 6;
  const map = Array.from({ length: rows }, () => '.'.repeat(cols));
  const lv = normLevel({ id: 'egen-' + Date.now().toString(36), name: newLevelName(), map, start: 'E', goal: 'W', inv: null, best: 0 });
  setCh(lv, 0, 2, 'A');
  setCh(lv, cols - 1, 2, 'B');
  return lv;
}

const copyLevel = (lv) => JSON.parse(JSON.stringify(lv));
// The puzzle itself (what a player solves): a change here makes old stars meaningless
const puzzleKey = (lv) => JSON.stringify([lv.map, lv.start, lv.goal, lv.tunnels, lv.inv,
  lv.switches, lv.cargo, lv.gates, lv.train, lv.deliver, lv.high, lv.ramps]);

// Put the tested working copy into "Mina banor" (replacing the old version).
// share = go straight on to the share box instead of the "Sparad!" message.
function saveDraft(share = false) {
  if (!draft.inv) return;
  const k = myLevels.findIndex((m) => m.id === draft.id);
  const old = k >= 0 ? myLevels[k] : null;
  const same = old && puzzleKey(old) === puzzleKey(draft);
  const lv = { ...copyLevel(draft), best: same ? old.best || 0 : 0 };
  if (same && old.friend) lv.friend = true; else delete lv.friend; // a changed friend's level is your own
  if (k >= 0) myLevels[k] = lv; else myLevels.unshift(lv);
  saveMyLevels();
  unsaved = false;
  Sound.coin();
  stopRun();
  showScreen('mine');
  if (share) return shareLevel(lv, `"${lv.name}" är sparad i Mina banor. `);
  showOverlay({
    icon: '💾', title: 'Sparad!',
    text: `"${lv.name}" finns nu i Mina banor. Där kan du spela den och dela den med en kompis.`,
    buttons: [{ label: 'OK', onClick: () => {} }],
  });
}

// Leave the editor (or a test run) for "Mina banor", asking first if there are unsaved changes
function leaveEditor() {
  const go = () => { unsaved = false; hideOverlay(); stopRun(); showScreen('mine'); };
  if (!unsaved) return go();
  showOverlay({
    icon: '💾', title: 'Inte sparad',
    text: draft.inv ? 'Du har inte sparat banan. Om du går nu försvinner ändringarna.'
      : 'Banan är inte sparad. Testa den och ta alla mynt (3 ⭐), så kan du spara den. Om du går nu försvinner ändringarna.',
    buttons: [
      { label: 'Släng ändringarna', alt: true, onClick: go },
      { label: draft.inv ? 'Spara' : 'Stanna kvar', onClick: () => { if (draft.inv) saveDraft(); } },
    ],
  });
}
window.addEventListener('beforeunload', (ev) => {
  if (unsaved && custom && (custom.kind === 'edit' || custom.kind === 'test')) { ev.preventDefault(); ev.returnValue = ''; }
});

// Stars on own levels: 3 = every coin (also when a level has more than two coins)
const customStars = (got, total) => (got >= total ? 3 : got > 0 ? 2 : 1);

// Remove whatever stands on a cell (and its half of a tunnel, its switch, load station,
// gate or lever), leaving grass. Removing a gate removes its lever too.
function clearCell(lv, x, y) {
  const ch = chAt(lv, x, y);
  if (ch === 'O') {
    for (const t of lv.tunnels) {
      const k = t.findIndex(([tx, ty]) => tx === x && ty === y);
      if (k >= 0) t.splice(k, 1);
    }
    lv.tunnels = lv.tunnels.filter((t) => t.length > 0);
  }
  if (ch === 'Y') lv.switches = lv.switches.filter((sw) => !isAt(sw.at, x, y));
  if (ch === 'L') lv.cargo = lv.cargo.filter((cg) => !isAt(cg.at, x, y));
  if (ch === 'G') {
    const g = lv.gates.find((gg) => isAt(gg.at, x, y));
    if (g && g.lever) setCh(lv, g.lever[0], g.lever[1], '.');
    lv.gates = lv.gates.filter((gg) => gg !== g);
  }
  if (ch === 'K') for (const g of lv.gates) if (isAt(g.lever, x, y)) g.lever = null;
  if (ch === 'R') lv.ramps = lv.ramps.filter((r) => !isAt(r.at, x, y));
  setCh(lv, x, y, '.');
}

// Next switch shape after `cur` (or the first one) whose three ends all lead onto the map
function nextSwitch(lv, x, y, cur) {
  const k = cur ? SW_CYCLE.findIndex((c) => c[0] === cur.stem && c[1] === cur.a && c[2] === cur.b) : -1;
  for (let i = 1; i <= SW_CYCLE.length; i++) {
    const c = SW_CYCLE[(k + i) % SW_CYCLE.length];
    if (openSides(lv, x, y, c).length === 3) return c;
  }
  return cur ? [cur.stem, cur.a, cur.b] : SW_CYCLE[0];
}

// Apply the current tool to a cell. drag = painting by dragging (no toggling or rotating).
// Returns true when the map changed.
function paint(c, drag) {
  const lv = draft, { x, y } = c, ch = chAt(lv, x, y);
  const tool = edTool;
  if (TERRAIN_CH[tool]) {
    if (ch === TERRAIN_CH[tool]) return false;
    clearCell(lv, x, y); setCh(lv, x, y, TERRAIN_CH[tool]);
    return true;
  }
  if (tool === 'coin') {
    if (ch === 'c') { if (drag) return false; setCh(lv, x, y, '.'); return true; }
    clearCell(lv, x, y); setCh(lv, x, y, 'c');
    return true;
  }
  if (tool === 'high') {
    // the first cell decides: dragging from low ground raises, from high ground lowers
    if (ch === 'R') return false;
    const now = isHighAt(lv, x, y);
    if (!drag && edDrag) edDrag.high = !now;
    const want = edDrag ? edDrag.high : !now;
    if (now === want) return false;
    setHigh(lv, x, y, want);
    return true;
  }
  if (drag) return false;
  if (tool === 'start' || tool === 'goal') {
    const mine = tool === 'start' ? 'A' : 'B', key = tool === 'start' ? 'start' : 'goal';
    if (ch === mine) { lv[key] = nextSide(lv, x, y, lv[key]); return true; }
    const old = findCh(lv, mine);
    if (old) setCh(lv, old[0], old[1], '.');
    clearCell(lv, x, y); setCh(lv, x, y, mine);
    // start: the way out; goal: the side the train comes in from. Prefer left to right.
    const pref = tool === 'start' ? ['E', 'S', 'N', 'W'] : ['W', 'N', 'S', 'E'];
    if (!openSides(lv, x, y, [lv[key]]).length) lv[key] = openSides(lv, x, y, pref)[0] || lv[key];
    return true;
  }
  if (tool === 'tunnel') {
    if (ch === 'O') {
      for (const t of lv.tunnels) for (const end of t) if (end[0] === x && end[1] === y) end[2] = nextSide(lv, x, y, end[2]);
      return true;
    }
    let t = lv.tunnels.find((tt) => tt.length === 1);
    if (!t) {
      if (lv.tunnels.length >= MAX_TUNNELS) { flashError(c); edHint(`Du kan ha högst ${MAX_TUNNELS} tunnlar.`); return false; }
      t = []; lv.tunnels.push(t);
    }
    clearCell(lv, x, y); // not a portal (handled above), so the tunnel list is untouched
    setCh(lv, x, y, 'O');
    const free = SIDES.filter((d) => {
      const nx = x + DX[DIR[d]], ny = y + DY[DIR[d]];
      return inMap(lv, nx, ny) && !'#T'.includes(chAt(lv, nx, ny));
    });
    t.push([x, y, free[0] || openSides(lv, x, y, SIDES)[0] || 'E']);
    return true;
  }
  if (tool === 'track') {
    const k = TRACK_CYCLE.indexOf(ch);
    if (k < 0) clearCell(lv, x, y);
    setCh(lv, x, y, TRACK_CYCLE[(k + 1) % TRACK_CYCLE.length]);
    return true;
  }
  const full = (n, max, what) => {
    if (n < max) return false;
    flashError(c); edHint(`Du kan ha högst ${max} ${what}.`);
    return true;
  };
  if (tool === 'switch') {
    let sw = lv.switches.find((s) => isAt(s.at, x, y));
    if (!sw) {
      if (full(lv.switches.length, MAX_SWITCHES, 'växlar')) return false;
      clearCell(lv, x, y); setCh(lv, x, y, 'Y');
      sw = { at: [x, y] };
      lv.switches.push(sw);
    }
    [sw.stem, sw.a, sw.b] = nextSwitch(lv, x, y, sw.stem ? sw : null);
    return true;
  }
  if (tool === 'cargo') {
    const cg = lv.cargo.find((g) => isAt(g.at, x, y));
    if (cg) {
      const k = CARGO_CYCLE.findIndex(([kind, axis]) => kind === cg.kind && axis === cg.axis);
      [cg.kind, cg.axis] = CARGO_CYCLE[(k + 1) % CARGO_CYCLE.length];
      return true;
    }
    if (full(lv.cargo.length, MAX_CARGO, 'lastplatser')) return false;
    clearCell(lv, x, y); setCh(lv, x, y, 'L');
    lv.cargo.push({ at: [x, y], axis: 'EW', kind: 'load' });
    return true;
  }
  if (tool === 'ramp') {
    const ups = rampUps(lv, x, y), r = lv.ramps.find((rr) => isAt(rr.at, x, y));
    if (!ups.length) {
      flashError(c);
      edHint('En backe måste ligga precis bredvid högland, med lågt land på andra sidan. Rita högland först.');
      return false;
    }
    if (r) {
      const next = ups[(ups.indexOf(r.up) + 1) % ups.length];
      if (next === r.up) return false;
      r.up = next;
      return true;
    }
    if (full(lv.ramps.length, MAX_RAMPS, 'backar')) return false;
    clearCell(lv, x, y); setHigh(lv, x, y, false); setCh(lv, x, y, 'R');
    lv.ramps.push({ at: [x, y], up: ups[0] });
    return true;
  }
  if (tool === 'gate') {
    // tap a gate or lever again to turn it; otherwise lay the lever of a gate that has none,
    // or a new gate
    const g = lv.gates.find((gg) => isAt(gg.at, x, y)), lg = lv.gates.find((gg) => isAt(gg.lever, x, y));
    if (g) { g.axis = g.axis === 'EW' ? 'NS' : 'EW'; return true; }
    if (lg) { lg.leverAxis = lg.leverAxis === 'EW' ? 'NS' : 'EW'; return true; }
    const waiting = lv.gates.find((gg) => !gg.lever);
    if (waiting) {
      clearCell(lv, x, y); setCh(lv, x, y, 'K');
      waiting.lever = [x, y]; waiting.leverAxis = 'EW';
      return true;
    }
    if (full(lv.gates.length, MAX_GATES, 'bommar')) return false;
    clearCell(lv, x, y); setCh(lv, x, y, 'G');
    lv.gates.push({ at: [x, y], axis: 'EW', lever: null, leverAxis: 'EW' });
    edHint('Lägg nu spaken till bommen (den får samma färg). Tåget måste köra förbi spaken innan bommen.');
    return true;
  }
  return false;
}

// The train settings (wagons, crates at the start, crates to deliver) from the steppers
function changeTrain(key, d) {
  const t = draft.train, before = JSON.stringify([t, draft.deliver]);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (key === 'wagons') t.wagons = clamp(t.wagons + d, 1, MAX_WAGONS);
  if (key === 'load') t.load += d;
  if (key === 'deliver') draft.deliver += d;
  t.load = clamp(t.load, 0, t.wagons);
  draft.deliver = clamp(draft.deliver, 0, t.wagons);
  if (JSON.stringify([t, draft.deliver]) === before) { Sound.error(); return; }
  Sound.place();
  edChanged();
}

// Something on the map changed: the level must be tested again
function edChanged() {
  draft.inv = null;
  unsaved = true;
  edRefresh();
}

function edRefresh() {
  parseLevel(editDef(draft), 0);
  resize();
  edUpdate();
}

// Board input while editing (called from js/game.js)
function editorPointerDown(c, ev) {
  if (!c) return;
  edDrag = { id: ev.pointerId, idx: c.y * cols + c.x };
  edHintText = null;
  if (paint(c, false)) { Sound.place(); edChanged(); } else edUpdate();
}
function editorPointerMove(c, ev) {
  if (!edDrag || edDrag.id !== ev.pointerId || !c) return;
  const idx = c.y * cols + c.x;
  if (idx === edDrag.idx) return;
  edDrag.idx = idx;
  if (paint(c, true)) { Sound.place(); edChanged(); }
}
function editorPointerUp() { edDrag = null; }
function editorErase(c) {
  if (!c || chAt(draft, c.x, c.y) === '.') return;
  clearCell(draft, c.x, c.y);
  Sound.remove();
  edChanged();
}

function resizeDraft(dc, dr) {
  const lv = draft, rows0 = lv.map.length, cols0 = lv.map[0].length;
  const nc = cols0 + dc, nr = rows0 + dr;
  if (nc < ED_MIN.cols || nc > ED_MAX.cols || nr < ED_MIN.rows || nr > ED_MAX.rows) return;
  // Clear what falls off the edge first (so half tunnels are removed properly)
  for (let y = 0; y < rows0; y++) for (let x = 0; x < cols0; x++) if (x >= nc || y >= nr) clearCell(lv, x, y);
  const fit = (rows) => Array.from({ length: nr }, (_, y) => (y < rows0 ? rows[y] : '').padEnd(nc, '.').slice(0, nc));
  lv.map = fit(lv.map);
  if (lv.high) { lv.high = fit(lv.high); if (!lv.high.some((r) => r.includes('^'))) lv.high = null; }
  Sound.place();
  edChanged();
}

// ---------- Editor screen ----------
// Tool icons are drawn with the game's own drawing code (emoji such as rock and coin are
// missing from older emoji fonts, e.g. on Windows 10).
function drawToolIcon(g, id) {
  const s = 96, th = theme();
  const grad = g.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, th.ground[0]); grad.addColorStop(1, th.ground[1]);
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
  const arrow = (x, y, ang, fill) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = fill; g.strokeStyle = '#fff'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(12, 0); g.lineTo(-8, -11); g.lineTo(-8, 11); g.closePath(); g.fill(); g.stroke();
    g.restore();
  };
  if (id === 'grass') {
    g.strokeStyle = th.blades[0]; g.lineWidth = 3; g.lineCap = 'round';
    for (const [x, y] of [[22, 60], [40, 40], [58, 66], [72, 34], [30, 80], [76, 78]]) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 3, y - 12); g.moveTo(x, y); g.lineTo(x + 4, y - 10); g.stroke();
    }
  } else if (id === 'rock') {
    drawRock(g, { seed: 0.37 }, 0, 0, s);
  } else if (id === 'tree') {
    drawTreeBase(g, { seed: 0.5 }, 0, 0, s); drawCanopy(g, 0.5, 0, 0, s, th);
  } else if (id === 'water') {
    const wg = g.createLinearGradient(0, 0, s, s);
    wg.addColorStop(0, th.water[0]); wg.addColorStop(1, th.water[1]);
    g.fillStyle = wg; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 4; g.lineCap = 'round';
    for (const [x, y] of [[18, 30], [46, 54], [22, 76]]) {
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 6, x + 20, y); g.quadraticCurveTo(x + 30, y + 6, x + 40, y); g.stroke();
    }
  } else if (id === 'high') {
    // a plateau in the middle of the icon, with its edges and shadow
    const p = 16, w = 64;
    const sg = g.createLinearGradient(0, p + w, 0, p + w + 18);
    sg.addColorStop(0, 'rgba(20,30,10,.3)'); sg.addColorStop(1, 'rgba(20,30,10,0)');
    g.fillStyle = sg; g.fillRect(p + 4, p + w, w, 18);
    g.fillStyle = th.high; g.fillRect(p, p, w, w);
    for (const side of [N, E, S, W]) drawBevel(g, p, p, w, side, true, true);
  } else if (id === 'ramp') {
    drawRampAt(g, 0, 0, s, N, false);
  } else if (id === 'coin') {
    g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.ellipse(52, 56, 26, 26, 0, 0, 7); g.fill();
    const cg = g.createRadialGradient(40, 38, 4, 48, 48, 28);
    cg.addColorStop(0, '#fff6c2'); cg.addColorStop(0.5, '#f4d03f'); cg.addColorStop(1, '#b7950b');
    g.fillStyle = cg; g.beginPath(); g.arc(48, 48, 26, 0, 7); g.fill();
    g.strokeStyle = '#9a7d0a'; g.lineWidth = 3; g.beginPath(); g.arc(48, 48, 18, 0, 7); g.stroke();
  } else if (id === 'start' || id === 'goal') {
    drawTrack(g, [[E, W]], 0, 0, s, STYLES.fixed);
    g.save(); g.translate(s / 2, s / 2); g.scale(s, s);
    drawPlatform(g, true, id === 'start' ? ROOF_START : ROOF_GOAL);
    g.restore();
    if (id === 'start') arrow(76, 48, 0, '#27ae60');
    else arrow(16, 48, 0, '#e74c3c');
  } else if (id === 'tunnel') {
    drawTrack(g, [[N, S]], 0, 0, s, STYLES.fixed);
    drawTunnelPortal(g, 0, 6, s * 0.94, S, TUNNEL_COLORS[0]);
  } else if (id === 'track') {
    drawTrack(g, [[S, E]], 0, 0, s, STYLES.fixed);
  } else if (id === 'switch') {
    drawTrack(g, [[W, N]], 0, 0, s, STYLES.dim);
    drawTrack(g, [[W, E]], 0, 0, s, STYLES.fixed);
    arrow(74, 48, 0, '#f1c40f');
  } else if (id === 'gate') {
    drawTrack(g, [[W, E]], 0, 0, s, STYLES.fixed);
    g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(48, 14, 9, 70);
    for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#fff' : '#e74c3c'; g.fillRect(44, 12 + k * 14, 9, 14); }
    for (const y of [12, 82]) {
      g.fillStyle = GATE_COLORS[0]; g.beginPath(); g.arc(48, y, 8, 0, 7); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    }
  } else if (id === 'cargo') {
    drawTrack(g, [[W, E]], 0, 0, s, STYLES.fixed);
    g.fillStyle = '#b8935c'; g.fillRect(4, 2, 88, 17);
    drawCrate(g, 30, 10, 13); drawCrate(g, 48, 10, 13);
    g.fillStyle = '#27ae60'; g.beginPath(); g.arc(74, 78, 15, 0, 7); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 16px "Trebuchet MS", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('+1', 74, 79);
  }
}

function buildToolButtons() {
  const box = $('edTools');
  box.innerHTML = '';
  for (const t of ED_TOOLS) {
    const b = document.createElement('button');
    b.className = 'tool-btn';
    b.dataset.tool = t.id;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    drawToolIcon(cv.getContext('2d'), t.id);
    const label = document.createElement('span');
    label.textContent = t.name;
    b.append(cv, label);
    b.addEventListener('click', () => { Sound.init(); edTool = t.id; edHintText = null; Sound.rotate(); edUpdate(); });
    box.appendChild(b);
  }
}

let edHintText = null; // a one-off message shown instead of the tool hint, until the next tap
function edHint(text) { edHintText = text; edUpdate(); }

function edUpdate() {
  for (const b of document.querySelectorAll('.tool-btn')) b.classList.toggle('selected', b.dataset.tool === edTool);
  const tool = ED_TOOLS.find((t) => t.id === edTool);
  $('edHint').textContent = edHintText || tool.hint;
  $('edW').textContent = draft.map[0].length;
  $('edH').textContent = draft.map.length;
  $('edWagons').textContent = draft.train.wagons;
  $('edLoad').textContent = draft.train.load;
  $('edDeliver').textContent = draft.deliver;
  // Checklist: 1 draw, 2 test with all coins, 3 save. The current step is highlighted.
  const tested = !!draft.inv, saved = tested && !unsaved;
  const state = tested ? { draw: 'done', test: 'done', save: saved ? 'done' : 'current' }
    : { draw: 'current', test: 'todo', save: 'todo' };
  for (const li of document.querySelectorAll('#edSteps li')) li.className = state[li.dataset.step];
  $('btnSave').classList.toggle('locked', !tested);
  $('btnSave').textContent = saved ? '✔ Sparad' : '💾 Spara';
  $('levelTitle').textContent = '✏️ ' + draft.name;
}

// Open a level in the editor (a copy: nothing changes in "Mina banor" until it is saved)
function enterEdit(lv) {
  draft = copyLevel(lv);
  delete draft.best;
  unsaved = !myLevels.some((m) => m.id === lv.id); // a new level is unsaved from the start
  testPlaced = null;
  showEditor();
}

function showEditor() {
  custom = { kind: 'edit' };
  mode = 'edit';
  run = null; particles = []; hover = null;
  parseLevel(editDef(draft), 0);
  showScreen('game');
  resize();
  $('edName').value = draft.name;
  $('tip').textContent = '💡 Rita din bana! Välj något och tryck på kartan. Sätt ut start, mål och mynt. Tryck sedan på Testa banan: när du tar dig till målet med alla mynt (3 ⭐) kan du spara den.';
  $('tip').classList.remove('hidden');
  buildToolButtons();
  edUpdate();
}

// What stops the level from being tested, or null when it is ready
function editProblem(lv) {
  const a = findCh(lv, 'A'), b = findCh(lv, 'B');
  if (!a) return 'Banan behöver en start. Välj 🚂 Start och tryck på kartan.';
  if (!b) return 'Banan behöver ett mål. Välj 🏁 Mål och tryck på kartan.';
  if (!openSides(lv, a[0], a[1], [lv.start]).length) return 'Startens pil pekar ut från kartan. Tryck på starten för att vrida den.';
  if (!openSides(lv, b[0], b[1], [lv.goal]).length) return 'Målets pil kommer från utanför kartan. Tryck på målet för att vrida det.';
  if (lv.tunnels.some((t) => t.length < 2)) return 'En tunnel har bara en öppning. Lägg ut den andra öppningen också.';
  if (lv.gates.some((g) => !g.lever)) return 'En bom saknar sin spak. Välj Bom och tryck där spaken ska stå.';
  if (lv.ramps.some((r) => !rampUps(lv, r.at[0], r.at[1]).includes(r.up))) {
    return 'En backe leder inte upp på högland. Tryck på backen för att vrida den, eller rita om höglandet.';
  }
  return null;
}

// The heaviest the train can get: 1 for the locomotive + wagons + crates
function maxWeight(lv) {
  const t = lv.train, loads = lv.cargo.some((cg) => cg.kind === 'load');
  return 1 + t.wagons + (loads ? t.wagons : t.load);
}

function startTest() {
  const problem = editProblem(draft);
  if (problem) {
    Sound.error();
    showOverlay({ icon: '🤔', title: 'Inte riktigt klar', text: problem, buttons: [{ label: 'OK', onClick: () => {} }] });
    return;
  }
  // Unlimited pieces. The steel bridge only when the train can get too heavy for a wooden one.
  const water = draft.map.some((row) => row.includes('~'));
  const heavy = maxWeight(draft) > BRIDGE_MAX.woodBridge;
  const unlimited = { straight: 99, curve: 99, cross: 99, woodBridge: water ? 99 : 0, steelBridge: water && heavy ? 99 : 0 };
  custom = { kind: 'test' };
  openLevel(playDef(draft, unlimited), '🔧 Testar: ' + draft.name,
    'Testa din bana! Kör till målet och ta alla mynt (3 ⭐), så kan du spara den. Du har hur många bitar du vill. Bitarna du använder blir de bitar andra får.');
  if (testPlaced) {
    for (const [idx, p] of testPlaced) {
      const c = cells[idx];
      if (c && canBuildOn(c) && fitsTerrain(p.type, c)) placed.set(idx, { ...p });
    }
    updateUI();
  }
}

function backToEdit() {
  if (mode === 'run' || mode === 'result') { hideOverlay(); stopRun(); }
  testPlaced = new Map(placed);
  showEditor();
}

// Spara while it is locked explains what is missing instead of doing nothing
function trySave() {
  if (draft.inv) { if (unsaved) saveDraft(); return; }
  Sound.error();
  showOverlay({
    icon: '⭐', title: 'Testa banan först',
    text: 'Tryck på Testa banan och kör till målet med alla mynt (3 ⭐). Då vet vi att banan går att klara, och då kan du spara den.',
    buttons: [{ label: 'OK', alt: true, onClick: () => {} }, { label: '▶ Testa banan', onClick: () => startTest() }],
  });
}

// Pieces the train drove over (pieces lying beside the route do not count)
function piecesOnRoute(r) {
  const inv = {}, seen = new Set();
  for (const s of r.trains.flatMap((tr) => tr.segs)) {
    const idx = s.y * cols + s.x;
    const p = placed.get(idx);
    if (!p || seen.has(idx)) continue;
    seen.add(idx);
    inv[p.type] = (inv[p.type] || 0) + 1;
  }
  return inv;
}

function piecesText(inv) {
  const names = { straight: ['rak', 'raka'], curve: ['kurva', 'kurvor'], cross: ['korsning', 'korsningar'],
    woodBridge: ['träbro', 'träbroar'], steelBridge: ['stålbro', 'stålbroar'], stoneBridge: ['stenbro', 'stenbroar'], signal: ['signal', 'signaler'],
    ySwitch: ['Y-växel', 'Y-växlar'], sideSwitch: ['växel', 'växlar'] };
  return PIECE_TYPES.filter((t) => inv[t]).map((t) => `${inv[t]} ${names[t][inv[t] === 1 ? 0 : 1]}`).join(', ');
}

// A win on a player-made level (called from finishRun in js/game.js)
function customWin(r) {
  const total = cells.filter((c) => c.coin).length;
  const got = r.coinsTaken.size;
  const stars = customStars(got, total);
  if (custom.kind === 'test') {
    if (got < total) {
      showOverlay({
        icon: '🎯', title: 'Nästan!', stars,
        text: `Tåget kom fram, men tog ${got} av ${total} mynt. Ta alla mynt (3 ⭐) för att kunna spara banan.`,
        buttons: [{ label: 'Bygg vidare', onClick: () => stopRun() }],
      });
      return;
    }
    draft.inv = piecesOnRoute(r);
    unsaved = true;
    testPlaced = new Map(placed);
    const n = Object.values(draft.inv).reduce((a, b) => a + b, 0);
    showOverlay({
      icon: '🎉', title: 'Banan går att klara!', stars,
      text: `Alla mynt! Du använde ${n} bitar: ${piecesText(draft.inv)}. Det är de bitarna den som spelar får.`,
      extra: 'Nu kan du spara banan och dela den med en kompis.',
      buttons: [
        { label: 'Ändra mer', alt: true, onClick: () => backToEdit() },
        { label: '💾 Spara', onClick: () => saveDraft() },
        { label: '🔗 Spara och dela', onClick: () => saveDraft(true) },
      ],
    });
    return;
  }
  const lv = myLevels.find((m) => m.id === custom.id);
  if (lv) { lv.best = Math.max(lv.best || 0, stars); saveMyLevels(); }
  showOverlay({
    icon: '🎉', title: 'Bra jobbat!', stars,
    text: got === total ? 'Alla mynt! Perfekt resa!' : 'Tåget kom fram! Kan du hitta en väg som tar alla mynt?',
    buttons: [
      { label: 'Försök igen', alt: true, onClick: () => stopRun() },
      { label: 'Mina banor', onClick: () => showScreen('mine') },
      ...(lv && lv.inv ? [{ label: '🔗 Dela', onClick: () => { stopRun(); shareLevel(lv); } }] : []),
    ],
  });
}

function playMine(lv) {
  if (!lv.inv) return;
  custom = { kind: 'play', id: lv.id };
  openLevel(playDef(lv, lv.inv), (lv.friend ? '🎁 ' : '⭐ ') + lv.name,
    lv.friend ? 'En bana från en kompis. Kan du ta alla mynt?' : 'Din egen bana. Kan du ta alla mynt?');
}

// ---------- "Mina banor" screen ----------
const THUMB_COLORS = { '.': '#9ccc65', c: '#9ccc65', '#': '#95a5a6', T: '#2e7d32', '~': '#3f97d8', A: '#e8705f', B: '#5dade2', O: '#8d6e63',
  Y: '#f1c40f', L: '#b8935c', G: '#e74c3c', K: '#e67e22', R: '#c2a878' };
function drawThumb(cv, lv) {
  const g = cv.getContext('2d');
  const H = lv.map.length, W = lv.map[0].length;
  const s = Math.floor(Math.min(cv.width / W, cv.height / H));
  const ox = (cv.width - W * s) / 2, oy = (cv.height - H * s) / 2;
  g.clearRect(0, 0, cv.width, cv.height);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = lv.map[y][x], px = ox + x * s, py = oy + y * s;
    g.fillStyle = THUMB_COLORS[ch] || '#9ccc65';
    g.fillRect(px, py, s, s);
    if (isHighAt(lv, x, y)) {
      g.fillStyle = 'rgba(255,250,200,.35)'; g.fillRect(px, py, s, s);
      if (y + 1 < H && !isHighAt(lv, x, y + 1)) { g.fillStyle = '#8a7a62'; g.fillRect(px, py + s - Math.max(1, s * 0.15), s, Math.max(1, s * 0.15)); }
    }
    if (ch === 'c') { g.fillStyle = '#f4d03f'; g.beginPath(); g.arc(px + s / 2, py + s / 2, s * 0.28, 0, 7); g.fill(); }
    if (FIXED[ch]) {
      g.strokeStyle = '#555'; g.lineWidth = Math.max(1, s * 0.15);
      g.beginPath();
      for (const [a, b] of connections(FIXED[ch])) {
        g.moveTo(px + s / 2 + DX[a] * s / 2, py + s / 2 + DY[a] * s / 2);
        g.lineTo(px + s / 2, py + s / 2);
        g.lineTo(px + s / 2 + DX[b] * s / 2, py + s / 2 + DY[b] * s / 2);
      }
      g.stroke();
    }
  }
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1;
  g.strokeRect(ox + 0.5, oy + 0.5, W * s - 1, H * s - 1);
}

function buildMyLevels() {
  const list = $('myLevelList');
  list.innerHTML = '';
  $('myEmpty').classList.toggle('hidden', myLevels.length > 0);
  for (const lv of myLevels) {
    const card = document.createElement('div');
    card.className = 'my-level';
    const cv = document.createElement('canvas');
    cv.width = 240; cv.height = 150;
    drawThumb(cv, lv);
    const name = document.createElement('div');
    name.className = 'shop-name';
    name.textContent = (lv.friend ? '🎁 ' : '') + lv.name;
    const status = document.createElement('div');
    status.className = 'my-status';
    status.textContent = !lv.inv ? '✏️ Inte testad än' :
      lv.best ? '⭐'.repeat(lv.best) + '☆'.repeat(3 - lv.best) : 'Klar att spela';
    const row = document.createElement('div');
    row.className = 'my-buttons';
    const btn = (icon, label, cls, onClick, disabled = false) => {
      const b = document.createElement('button');
      b.className = cls; b.disabled = disabled;
      const i = document.createElement('span');
      i.className = 'icon'; i.textContent = icon;
      b.append(i);
      if (label) { const t = document.createElement('span'); t.textContent = label; b.append(t); }
      if (!label) b.title = 'Ta bort';
      b.addEventListener('click', () => { Sound.init(); onClick(); });
      row.appendChild(b);
    };
    btn('▶', 'Spela', 'play', () => playMine(lv), !lv.inv);
    btn('✏️', 'Ändra', 'edit', () => enterEdit(lv));
    btn('🔗', 'Dela', 'share', () => shareLevel(lv), !lv.inv);
    btn('🗑️', '', 'delete', () => deleteLevel(lv));
    card.append(cv, name, status, row);
    list.appendChild(card);
  }
}

function deleteLevel(lv) {
  showOverlay({
    icon: '🗑️', title: 'Ta bort banan?', text: `"${lv.name}" försvinner för alltid.`,
    buttons: [
      { label: 'Nej', alt: true, onClick: () => {} },
      { label: 'Ja, ta bort', onClick: () => {
        myLevels = myLevels.filter((m) => m !== lv);
        saveMyLevels(); Sound.remove(); buildMyLevels();
      } },
    ],
  });
}

// ---------- Sharing by link: index.html?bana=<code> ----------
// The code is the level as JSON in URL-safe base64. Anyone can make a link, so a level read
// from a link is checked carefully before it is used.
function encodeLevel(lv) {
  const data = { n: lv.name, m: lv.map, s: lv.start, g: lv.goal, t: lv.tunnels, i: lv.inv };
  // only what the level uses, so simple levels keep short links (and old links still work)
  if (lv.switches.length) data.sw = lv.switches.map((w) => [...w.at, w.stem, w.a, w.b]);
  if (lv.cargo.length) data.cg = lv.cargo.map((cg) => [...cg.at, cg.axis, cg.kind]);
  if (lv.gates.length) data.gt = lv.gates.map((g) => [...g.at, g.axis, ...g.lever, g.leverAxis]);
  if (lv.train.wagons !== 2 || lv.train.load) data.tr = [lv.train.wagons, lv.train.load];
  if (lv.deliver) data.dl = lv.deliver;
  if (lv.high) data.hi = lv.high;
  if (lv.ramps.length) data.rp = lv.ramps.map((r) => [...r.at, r.up]);
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeLevel(code) {
  try {
    const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
    return checkShared(d);
  } catch (e) { return null; }
}

function checkShared(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.m)) return null;
  const map = d.m, H = map.length;
  if (H < ED_MIN.rows || H > ED_MAX.rows) return null;
  const W = typeof map[0] === 'string' ? map[0].length : 0;
  if (W < ED_MIN.cols || W > ED_MAX.cols) return null;
  if (!map.every((row) => typeof row === 'string' && row.length === W && ED_CHARS.test(row))) return null;
  const count = (ch) => map.join('').split(ch).length - 1;
  if (count('A') !== 1 || count('B') !== 1) return null;
  if (!SIDES.includes(d.s) || !SIDES.includes(d.g)) return null;
  const tunnels = Array.isArray(d.t) ? d.t : [];
  if (tunnels.length > MAX_TUNNELS) return null;
  const ends = new Set();
  for (const t of tunnels) {
    if (!Array.isArray(t) || t.length !== 2) return null;
    for (const e of t) {
      if (!Array.isArray(e) || e.length !== 3) return null;
      const [x, y, side] = e;
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) return null;
      if (map[y][x] !== 'O' || !SIDES.includes(side) || ends.has(y * W + x)) return null;
      ends.add(y * W + x);
    }
  }
  if (ends.size !== count('O')) return null;
  if (!d.i || typeof d.i !== 'object') return null;
  const inv = {};
  for (const [k, v] of Object.entries(d.i)) {
    if (!PIECE_TYPES.includes(k) || !Number.isInteger(v) || v < 0 || v > W * H) return null;
    if (v) inv[k] = v;
  }
  // Switches, load stations, gates with levers: each on its own cell with the right letter
  const used = new Set();
  const cellOk = (x, y, ch) => {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) return false;
    if (map[y][x] !== ch || used.has(y * W + x)) return false;
    used.add(y * W + x);
    return true;
  };
  const list = (v, max, len) => (v === undefined ? [] :
    Array.isArray(v) && v.length <= max && v.every((e) => Array.isArray(e) && e.length === len) ? v : null);
  const sw = list(d.sw, MAX_SWITCHES, 5), cg = list(d.cg, MAX_CARGO, 4), gt = list(d.gt, MAX_GATES, 6), rp = list(d.rp, MAX_RAMPS, 3);
  if (!sw || !cg || !gt || !rp) return null;
  const switches = [], cargo = [], gates = [], ramps = [];
  for (const [x, y, stem, a, b] of sw) {
    if (!cellOk(x, y, 'Y') || new Set([stem, a, b]).size !== 3 || ![stem, a, b].every((s) => SIDES.includes(s))) return null;
    switches.push({ at: [x, y], stem, a, b });
  }
  for (const [x, y, axis, kind] of cg) {
    if (!cellOk(x, y, 'L') || !['EW', 'NS'].includes(axis) || !['load', 'unload'].includes(kind)) return null;
    cargo.push({ at: [x, y], axis, kind });
  }
  for (const [x, y, axis, lx, ly, leverAxis] of gt) {
    if (!cellOk(x, y, 'G') || !cellOk(lx, ly, 'K') || ![axis, leverAxis].every((a) => ['EW', 'NS'].includes(a))) return null;
    gates.push({ at: [x, y], axis, lever: [lx, ly], leverAxis });
  }
  for (const [x, y, up] of rp) {
    if (!cellOk(x, y, 'R') || !SIDES.includes(up)) return null;
    ramps.push({ at: [x, y], up });
  }
  let high = null;
  if (d.hi !== undefined) {
    if (!Array.isArray(d.hi) || d.hi.length !== H || !d.hi.every((r) => typeof r === 'string' && r.length === W && /^[.^]+$/.test(r))) return null;
    if (d.hi.some((r) => r.includes('^'))) high = d.hi.slice();
  }
  if (count('R') !== ramps.length) return null;
  if (count('Y') !== switches.length || count('L') !== cargo.length || count('G') !== gates.length || count('K') !== gates.length) return null;
  const [wagons, load] = d.tr === undefined ? [2, 0] : Array.isArray(d.tr) ? d.tr : [];
  if (!Number.isInteger(wagons) || wagons < 1 || wagons > MAX_WAGONS || !Number.isInteger(load) || load < 0 || load > wagons) return null;
  const deliver = d.dl === undefined ? 0 : d.dl;
  if (!Number.isInteger(deliver) || deliver < 0 || deliver > wagons) return null;
  const name = (typeof d.n === 'string' ? d.n.trim().slice(0, 24) : '') || 'Kompisens bana';
  const lv = { name, map: map.slice(), start: d.s, goal: d.g, tunnels: tunnels.map((t) => t.map((e) => e.slice())), inv,
    switches, cargo, gates, train: { wagons, load }, deliver, high, ramps };
  if (editProblem(lv)) return null;
  return lv;
}

function shareLink(lv) {
  return location.href.split(/[?#]/)[0] + '?bana=' + encodeLevel(lv);
}

function shareLevel(lv, before = '') {
  const link = shareLink(lv);
  const copy = () => {
    const f = $('ovField');
    f.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { /* ignore */ }
    $('ovExtra').textContent = ok ? '✅ Länken är kopierad!' : 'Markera länken och kopiera den.';
  };
  showOverlay({
    icon: '🔗', title: 'Dela banan',
    text: `${before}Skicka länken till en kompis, så kan hen spela "${lv.name}".`,
    field: link,
    buttons: [
      { label: 'Klar', alt: true, onClick: () => {} },
      { label: 'Kopiera', keepOpen: true, onClick: () => {
        if (navigator.clipboard && window.isSecureContext) {
          navigator.clipboard.writeText(link).then(() => { $('ovExtra').textContent = '✅ Länken är kopierad!'; }, copy);
        } else copy();
      } },
    ],
  });
}

// A level opened from a link is kept in "Mina banor" (once) and started right away
function openSharedLink(code) {
  const lv = decodeLevel(code);
  if (!lv) {
    showScreen('mine');
    showOverlay({ icon: '🤔', title: 'Länken fungerar inte', text: 'Banan i länken gick inte att läsa. Be kompisen skicka den igen.',
      buttons: [{ label: 'OK', onClick: () => {} }] });
    return;
  }
  const same = (m) => m.name === lv.name && puzzleKey(m) === puzzleKey(lv);
  let mine = myLevels.find(same);
  if (!mine) {
    mine = { id: 'egen-' + Date.now().toString(36), ...lv, best: 0, friend: true };
    myLevels.unshift(mine);
    saveMyLevels();
  }
  playMine(mine);
}

// ---------- Buttons ----------
$('btnMine').addEventListener('click', () => { Sound.init(); showScreen('mine'); });
$('btnMineBack').addEventListener('click', () => showScreen('levels'));
$('btnNewLevel').addEventListener('click', () => { Sound.init(); enterEdit(newDraft()); });
$('btnTest').addEventListener('click', () => { Sound.init(); startTest(); });
$('btnSave').addEventListener('click', () => { Sound.init(); trySave(); });
$('btnEdExit').addEventListener('click', () => leaveEditor());
$('btnBackToEdit').addEventListener('click', () => backToEdit());
$('edName').addEventListener('input', () => {
  // A new name needs no new test: the puzzle is the same
  draft.name = $('edName').value.trim().slice(0, 24) || 'Namnlös bana';
  unsaved = true;
  edUpdate();
});
for (const b of document.querySelectorAll('[data-train]')) {
  b.addEventListener('click', () => {
    const [key, d] = b.dataset.train.split(',');
    changeTrain(key, +d);
  });
}
for (const b of document.querySelectorAll('[data-size]')) {
  b.addEventListener('click', () => {
    const [dc, dr] = b.dataset.size.split(',').map(Number);
    resizeDraft(dc, dr);
  });
}

const sharedCode = new URLSearchParams(location.search).get('bana');
if (sharedCode) openSharedLink(sharedCode);
