'use strict';

// ---------- Constants ----------
const N = 0, E = 1, S = 2, W = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const DIR = { N, E, S, W };
const opp = (d) => (d + 2) % 4;

// Map characters for fixed (locked) track
const FIXED = {
  '-': { type: 'straight', o: 1 }, '|': { type: 'straight', o: 0 }, '+': { type: 'cross', o: 0 },
  '1': { type: 'curve', o: 0 }, '2': { type: 'curve', o: 1 }, '3': { type: 'curve', o: 2 }, '4': { type: 'curve', o: 3 },
};
const PIECE_TYPES = ['straight', 'curve', 'cross'];
const PIECE_NAMES = { straight: 'Rak', curve: 'Kurva', cross: 'Korsning' };
const ORIENTS = { straight: 2, curve: 4, cross: 1 };

const TRAIN_SPEED = 2.0;   // cells per second
const CAR_GAP = 0.72;      // distance between car centres (cells)
const SAVE_KEY = 'tagbanan-save-v1';

// ---------- Track geometry ----------
// straight o: 0 = N-S, 1 = E-W. curve o: connects side o and side o+1. cross: both straights.
function connections(p) {
  if (p.type === 'straight') return [[p.o, p.o + 2]];
  if (p.type === 'curve') return [[p.o, (p.o + 1) % 4]];
  return [[N, S], [E, W]];
}
function exitFor(p, entry) {
  for (const [a, b] of connections(p)) {
    if (a === entry) return b;
    if (b === entry) return a;
  }
  return -1;
}

// ---------- Save data ----------
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && Array.isArray(s.stars)) return s;
  } catch (e) { /* ignore */ }
  return { unlocked: 1, stars: [], sound: true };
}
function writeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ }
}
let save = loadSave();
// Secret test link: index.html?alla opens every level. Not saved, so the
// normal unlock order is back as soon as the page is opened without it.
const UNLOCK_ALL = new URLSearchParams(location.search).has('alla');

// ---------- Sound (WebAudio, no files needed) ----------
const Sound = {
  ctx: null,
  init() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, type = 'sine', vol = 0.15, delay = 0, slideTo = null) {
    if (!save.sound || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur, vol = 0.2, delay = 0, lowpass = 1200) {
    if (!save.sound || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = lowpass;
    src.buffer = buf; g.gain.value = vol;
    src.connect(f).connect(g).connect(this.ctx.destination);
    src.start(t);
  },
  place() { this.tone(520, 0.08, 'triangle', 0.12); },
  rotate() { this.tone(700, 0.06, 'triangle', 0.08); },
  remove() { this.tone(300, 0.1, 'triangle', 0.1, 0, 180); },
  error() { this.tone(140, 0.18, 'square', 0.06); },
  coin() { this.tone(1320, 0.1, 'square', 0.06); this.tone(1760, 0.25, 'square', 0.06, 0.08); },
  whistle() {
    this.tone(587, 0.35, 'triangle', 0.12); this.tone(740, 0.35, 'triangle', 0.1);
    this.tone(587, 0.5, 'triangle', 0.12, 0.42); this.tone(740, 0.5, 'triangle', 0.1, 0.42);
  },
  chug() { this.noise(0.08, 0.05, 0, 700); },
  crash() { this.noise(0.6, 0.35, 0, 900); this.tone(200, 0.5, 'sawtooth', 0.08, 0, 60); },
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.14, i * 0.12)); },
};

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');

// ---------- Game state ----------
let levelIndex = 0;
let L = null;              // current level definition
let cols = 0, rows = 0, CS = 80;
let cells = [];            // parsed cells
let startCell = null, goalCell = null, startDir = E, goalSide = W;
let placed = new Map();    // cell index -> { type, o }
let selected = 'straight';
const ghostO = { straight: 1, curve: 0, cross: 0 };
let hover = null;          // { x, y }
let mode = 'build';        // 'build' | 'run' | 'result'
let run = null;            // active run data
let particles = [];
let shake = 0;
let time = 0;
let errorFlash = null;     // { idx, t } cell flashing red
let portals = new Map();   // cell index -> { side, to: [x, y], outDir, color }
let switches = new Map();  // cell index -> { k, stem, a, b }
const TUNNEL_COLORS = ['#8e44ad', '#e67e22', '#16a085', '#c0392b'];

// ---------- Level loading ----------
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

function loadLevel(i) {
  levelIndex = i;
  L = LEVELS[i];
  rows = L.map.length; cols = L.map[0].length;
  cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const ch = L.map[y][x];
      const c = { x, y, terrain: 'grass', coin: false, fixed: null, station: null, seed: hash(y * 31 + x + i * 7) };
      if (ch === '#') c.terrain = 'rock';
      else if (ch === 'T') c.terrain = 'tree';
      else if (ch === '~') c.terrain = 'water';
      else if (ch === 'c') c.coin = true;
      else if (ch === 'A') { c.station = 'start'; startCell = c; }
      else if (ch === 'B') { c.station = 'goal'; goalCell = c; }
      else if (ch === 'O') c.portal = true;
      else if (ch === 'Y') c.sw = true;
      else if (FIXED[ch]) c.fixed = { ...FIXED[ch] };
      cells.push(c);
    }
  }
  portals = new Map();
  (L.tunnels || []).forEach(([[ax, ay, as], [bx, by, bs]], k) => {
    portals.set(ay * cols + ax, { side: DIR[as], to: [bx, by], outDir: DIR[bs], color: TUNNEL_COLORS[k % 4] });
    portals.set(by * cols + bx, { side: DIR[bs], to: [ax, ay], outDir: DIR[as], color: TUNNEL_COLORS[k % 4] });
  });
  switches = new Map();
  (L.switches || []).forEach((sw, k) => {
    switches.set(sw.at[1] * cols + sw.at[0], { k, stem: DIR[sw.stem], a: DIR[sw.a], b: DIR[sw.b], merge: !!sw.merge });
  });
  startDir = DIR[L.start];
  goalSide = DIR[L.goal];
  placed = new Map();
  selected = L.inv.straight > 0 ? 'straight' : (L.inv.curve > 0 ? 'curve' : 'cross');
  mode = 'build';
  run = null;
  particles = [];
  resize();
  $('levelTitle').textContent = `Bana ${i + 1}: ${L.name}`;
  $('tip').textContent = '💡 ' + L.tip;
  buildPieceButtons();
  updateUI();
  showScreen('game');
}

// Must match the narrow-layout media query in style.css.
const isNarrow = () => window.matchMedia('(max-width: 760px) and (orientation: portrait)').matches;

function resize() {
  if (!L) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  const headerH = document.querySelector('header').offsetHeight;
  let maxW, maxH;
  if (isNarrow()) {
    // Board on top, compact panel (pieces + buttons, ~180px) below it.
    maxW = vw - 16;
    maxH = vh - headerH - 16 - 180;
  } else {
    // Board beside the panel; leave room for the tip only on tall screens.
    const panelW = $('panel').offsetWidth || 260;
    maxW = Math.min(760, vw - panelW - 100);
    const short = vh <= 560; // matches the short-screen media query
    maxH = vh - headerH - (short ? 32 : 48) - (short ? 0 : 110);
  }
  CS = Math.max(28, Math.min(96, Math.floor(maxW / cols), Math.floor(maxH / rows)));
  const dpr = window.devicePixelRatio || 1;
  canvas.width = cols * CS * dpr;
  canvas.height = rows * CS * dpr;
  canvas.style.width = cols * CS + 'px';
  canvas.style.height = rows * CS + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  $('tip').style.width = cols * CS + 'px';
}

const cellAt = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows) ? null : cells[y * cols + x];
const pieceAt = (c) => c.fixed || placed.get(c.y * cols + c.x) || null;

function usedCount(type) {
  let n = 0;
  for (const p of placed.values()) if (p.type === type) n++;
  return n;
}
const leftCount = (type) => L.inv[type] - usedCount(type);

function canBuildOn(c) {
  return c && !c.fixed && !c.station && !c.portal && !c.sw && (c.terrain === 'grass' || c.terrain === 'water');
}

// ---------- UI ----------
function showScreen(which) {
  $('gameScreen').classList.toggle('hidden', which !== 'game');
  $('levelScreen').classList.toggle('hidden', which !== 'levels');
  if (which === 'levels') { buildLevelGrid(); $('levelTitle').textContent = ''; }
}

function buildPieceButtons() {
  const box = $('pieces');
  box.innerHTML = '';
  PIECE_TYPES.forEach((t, k) => {
    if (L.inv[t] <= 0) return;
    const b = document.createElement('button');
    b.className = 'piece-btn';
    b.dataset.type = t;
    b.title = `${PIECE_NAMES[t]} (tangent ${k + 1})`;
    const cv = document.createElement('canvas');
    cv.width = 96; cv.height = 96;
    const label = document.createElement('span');
    label.textContent = PIECE_NAMES[t];
    const count = document.createElement('span');
    count.className = 'count';
    b.append(cv, label, count);
    // Tapping the already selected piece rotates it (no R key or wheel on touch screens).
    b.addEventListener('click', () => {
      Sound.init();
      if (selected === t && mode === 'build' && ORIENTS[t] > 1) rotateGhost();
      else { selected = t; updateUI(); }
    });
    box.appendChild(b);
  });
}

function updateUI() {
  for (const b of document.querySelectorAll('.piece-btn')) {
    const t = b.dataset.type;
    const left = leftCount(t);
    b.classList.toggle('selected', t === selected);
    b.classList.toggle('empty', left <= 0);
    b.querySelector('.count').textContent = '× ' + left;
    const c2 = b.querySelector('canvas').getContext('2d');
    c2.clearRect(0, 0, 96, 96);
    drawPiece(c2, { type: t, o: ghostO[t] }, 0, 0, 96, PLAYER_STYLE);
  }
  const running = mode !== 'build';
  const btn = $('btnRun');
  btn.textContent = running ? '■ Stoppa' : '▶ Kör!';
  btn.className = 'big ' + (running ? 'stop' : 'go');
  $('btnClear').disabled = running;
  const total = cells.filter((c) => c.coin).length;
  const got = run ? run.coinsTaken.size : 0;
  $('coinInfo').textContent = `🪙 Mynt: ${got} / ${total}`;
}

function buildLevelGrid() {
  const grid = $('levelGrid');
  grid.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const b = document.createElement('button');
    const locked = !UNLOCK_ALL && i + 1 > save.unlocked;
    b.className = 'level-btn' + (locked ? ' locked' : '') + (i >= 12 ? ' expert' : '');
    const st = save.stars[i] || 0;
    b.innerHTML = `<span class="num">${locked ? '🔒' : i + 1}</span>${lv.name}` +
      (i >= 12 ? '<span class="tag">Expert</span>' : '') +
      `<span class="stars">${locked ? '' : '⭐'.repeat(st) + '☆'.repeat(3 - st)}</span>`;
    b.disabled = locked;
    b.addEventListener('click', () => { Sound.init(); loadLevel(i); });
    grid.appendChild(b);
  });
}

function showOverlay({ icon, title, stars = null, text, buttons }) {
  $('ovIcon').textContent = icon;
  $('ovTitle').textContent = title;
  $('ovText').textContent = text;
  $('ovStars').innerHTML = stars === null ? '' :
    [0, 1, 2].map((k) => `<span class="${k < stars ? '' : 'off'}">⭐</span>`).join('');
  const bb = $('ovButtons');
  bb.innerHTML = '';
  for (const btn of buttons) {
    const b = document.createElement('button');
    b.textContent = btn.label;
    if (btn.alt) b.className = 'alt';
    b.addEventListener('click', () => { hideOverlay(); btn.onClick(); });
    bb.appendChild(b);
  }
  $('overlay').classList.remove('hidden');
}
function hideOverlay() { $('overlay').classList.add('hidden'); }

// ---------- Input ----------
function cellFromEvent(ev) {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((ev.clientX - r.left) / CS);
  const y = Math.floor((ev.clientY - r.top) / CS);
  return cellAt(x, y);
}

function flashError(c) {
  Sound.error();
  if (c) errorFlash = { idx: c.y * cols + c.x, t: 0.4 };
}

function rotateGhost() {
  ghostO[selected] = (ghostO[selected] + 1) % ORIENTS[selected];
  Sound.rotate();
  updateUI();
}

// Place a piece on an empty cell, or rotate the piece already there.
function tapCell(c) {
  if (mode !== 'build' || !c) return;
  const idx = c.y * cols + c.x;
  const p = placed.get(idx);
  if (p) {
    if (ORIENTS[p.type] > 1) { p.o = (p.o + 1) % ORIENTS[p.type]; ghostO[p.type] = p.o; Sound.rotate(); updateUI(); }
    return;
  }
  if (!canBuildOn(c)) return flashError(c);
  if (c.terrain === 'water' && selected !== 'straight') return flashError(c);
  if (leftCount(selected) <= 0) return flashError(c);
  placed.set(idx, { type: selected, o: ghostO[selected] });
  Sound.place();
  updateUI();
}

function removeAt(c) {
  if (mode !== 'build' || !c) return false;
  const idx = c.y * cols + c.x;
  if (!placed.has(idx)) return false;
  placed.delete(idx);
  Sound.remove();
  updateUI();
  return true;
}

// Mouse: left button acts on press, right button removes.
// Touch/pen: a tap acts on release, holding a finger on a piece removes it.
const LONG_PRESS_MS = 450;
let press = null;            // { id, c, timer, long }
let lastPointer = 'mouse';

function cancelPress() {
  if (press) clearTimeout(press.timer);
  press = null;
}

canvas.addEventListener('pointerdown', (ev) => {
  Sound.init();
  lastPointer = ev.pointerType;
  const c = cellFromEvent(ev);
  if (ev.pointerType === 'mouse') {
    if (ev.button === 0) tapCell(c);
    return;
  }
  hover = null;
  cancelPress();
  if (mode !== 'build' || !c) return;
  press = { id: ev.pointerId, c, long: false, timer: 0 };
  press.timer = setTimeout(() => {
    if (!press) return;
    press.long = true;
    if (removeAt(press.c) && navigator.vibrate) navigator.vibrate(30);
  }, LONG_PRESS_MS);
});

canvas.addEventListener('pointermove', (ev) => {
  const c = cellFromEvent(ev);
  if (ev.pointerType === 'mouse') { hover = c ? { x: c.x, y: c.y } : null; return; }
  // Sliding the finger to another cell cancels the tap / long press.
  if (press && press.id === ev.pointerId && c !== press.c) cancelPress();
});

canvas.addEventListener('pointerup', (ev) => {
  if (ev.pointerType === 'mouse' || !press || press.id !== ev.pointerId) return;
  Sound.init(); // iOS only unlocks audio on touch end
  const { c, long } = press;
  cancelPress();
  if (!long) tapCell(c);
});
canvas.addEventListener('pointercancel', cancelPress);
canvas.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') hover = null; });

canvas.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (lastPointer === 'mouse') removeAt(cellFromEvent(ev)); // touch long press is handled above
});

canvas.addEventListener('wheel', (ev) => {
  if (mode !== 'build') return;
  ev.preventDefault();
  const c = cellFromEvent(ev);
  const p = c && placed.get(c.y * cols + c.x);
  if (p && ORIENTS[p.type] > 1) {
    const step = ev.deltaY > 0 ? 1 : ORIENTS[p.type] - 1;
    p.o = (p.o + step) % ORIENTS[p.type];
    Sound.rotate();
  } else {
    rotateGhost();
  }
}, { passive: false });

window.addEventListener('keydown', (ev) => {
  if (!L || !$('overlay').classList.contains('hidden') || $('gameScreen').classList.contains('hidden')) return;
  if (ev.key === 'r' || ev.key === 'R') { if (mode === 'build') rotateGhost(); }
  else if (ev.key === '1' || ev.key === '2' || ev.key === '3') {
    const t = PIECE_TYPES[+ev.key - 1];
    if (L.inv[t] > 0) { selected = t; updateUI(); }
  } else if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggleRun(); }
});

window.addEventListener('resize', resize);

$('btnRun').addEventListener('click', () => { Sound.init(); toggleRun(); });
$('btnClear').addEventListener('click', () => { if (mode === 'build') { placed.clear(); Sound.remove(); updateUI(); } });
$('btnLevels').addEventListener('click', () => { stopRun(); hideOverlay(); showScreen('levels'); });
$('btnSound').addEventListener('click', () => {
  save.sound = !save.sound; writeSave();
  $('btnSound').textContent = save.sound ? '🔊' : '🔇';
});
$('btnReset').addEventListener('click', () => {
  showOverlay({
    icon: '⚠️', title: 'Börja om?', text: 'Alla stjärnor och upplåsta banor försvinner.',
    buttons: [
      { label: 'Nej', alt: true, onClick: () => {} },
      { label: 'Ja, börja om', onClick: () => { save = { unlocked: 1, stars: [], sound: save.sound }; writeSave(); buildLevelGrid(); } },
    ],
  });
});

// ---------- Simulation ----------
// Builds the full path the train will take, before animating it.
function simulate() {
  const segs = [{ x: startCell.x, y: startCell.y, from: opp(startDir), to: startDir, kind: 'start' }];
  let x = startCell.x, y = startCell.y, dir = startDir;
  const seen = new Map();
  const swState = (L.switches || []).map(() => 0);
  for (let guard = 0; guard < 2000; guard++) {
    const nx = x + DX[dir], ny = y + DY[dir], entry = opp(dir);
    const c = cellAt(nx, ny);
    const fail = (reason) => ({ segs, result: 'crash', reason, at: { x: x + 0.5 + DX[dir] * 0.5, y: y + 0.5 + DY[dir] * 0.5 } });
    if (!c) return fail('offmap');
    if (c.station === 'goal') {
      if (entry === goalSide) { segs.push({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'goal' }); return { segs, result: 'win' }; }
      return fail('wrongside');
    }
    if (c.station === 'start') return fail('nopiece');
    const idx = ny * cols + nx;
    const key = idx * 4 + entry + ':' + swState.join('');
    if (seen.has(key)) {
      // Endless loop: let the train go round once more so the child sees it, then stop.
      const loop = segs.slice(seen.get(key));
      segs.push(...loop.map((s) => ({ ...s })));
      return { segs, result: 'loop' };
    }
    seen.set(key, segs.length);
    if (c.portal) {
      const pt = portals.get(idx);
      if (entry !== pt.side) return fail('tunnelside');
      const [tx, ty] = pt.to;
      segs.push({ x: nx, y: ny, from: entry, kind: 'tunnelIn' });
      segs.push({ x: tx, y: ty, kind: 'tunnel' });
      segs.push({ x: tx, y: ty, to: pt.outDir, kind: 'tunnelOut' });
      x = tx; y = ty; dir = pt.outDir;
      continue;
    }
    if (c.sw) {
      const sw = switches.get(idx);
      let ex;
      if (entry === sw.stem) { ex = swState[sw.k] ? sw.b : sw.a; swState[sw.k] ^= 1; }
      else if (entry === sw.a || entry === sw.b) ex = sw.stem;
      else return fail('mismatch');
      segs.push({ x: nx, y: ny, from: entry, to: ex, kind: 'normal', toggle: entry === sw.stem ? sw.k : -1 });
      x = nx; y = ny; dir = ex;
      continue;
    }
    const p = pieceAt(c);
    if (!p) return fail(c.terrain === 'rock' || c.terrain === 'tree' ? 'obstacle' : 'nopiece');
    const ex = exitFor(p, entry);
    if (ex < 0) return fail('mismatch');
    segs.push({ x: nx, y: ny, from: entry, to: ex, kind: 'normal' });
    x = nx; y = ny; dir = ex;
  }
  return { segs, result: 'loop' };
}

function edgePoint(x, y, s) { return { x: x + 0.5 + DX[s] * 0.5, y: y + 0.5 + DY[s] * 0.5 }; }

function segLength(s) {
  if (s.kind === 'tunnel') return 0.8;
  if (s.kind !== 'normal') return 0.5;
  return s.to === opp(s.from) ? 1 : Math.PI / 4;
}

function segPoint(s, t) {
  const cx = s.x + 0.5, cy = s.y + 0.5;
  if (s.kind === 'tunnel') return { x: s.x + 0.5, y: s.y + 0.5, hidden: true };
  if (s.kind === 'tunnelIn') { const e = edgePoint(s.x, s.y, s.from); return { x: e.x + (cx - e.x) * t, y: e.y + (cy - e.y) * t, hidden: t > 0.8 }; }
  if (s.kind === 'tunnelOut') { const e = edgePoint(s.x, s.y, s.to); return { x: cx + (e.x - cx) * t, y: cy + (e.y - cy) * t, hidden: t < 0.2 }; }
  if (s.kind === 'start') { const e = edgePoint(s.x, s.y, s.to); return { x: cx + (e.x - cx) * t, y: cy + (e.y - cy) * t }; }
  if (s.kind === 'goal') { const e = edgePoint(s.x, s.y, s.from); return { x: e.x + (cx - e.x) * t, y: e.y + (cy - e.y) * t }; }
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

function posAt(d) {
  if (d <= 0) {
    return { x: startCell.x + 0.5 + DX[startDir] * d, y: startCell.y + 0.5 + DY[startDir] * d };
  }
  const { segs, cum } = run;
  if (d >= run.total) return segPoint(segs[segs.length - 1], 1);
  let i = 0;
  while (i < segs.length - 1 && cum[i + 1] <= d) i++;
  return segPoint(segs[i], (d - cum[i]) / segLength(segs[i]));
}

function poseAt(d) {
  const p = posAt(d);
  const a = posAt(d - 0.03), b = posAt(d + 0.03);
  return { x: p.x, y: p.y, hidden: !!p.hidden, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}

// Current position of switch k (0 = branch a, 1 = branch b), as seen by the player.
function switchState(k) {
  if (!run || !run.toggles) return 0;
  let n = 0;
  for (const t of run.toggles) if (t.k === k && run.dist >= t.d) n++;
  return n % 2;
}

function toggleRun() {
  if (mode === 'build') startRun();
  else { hideOverlay(); stopRun(); }
}

function startRun() {
  const sim = simulate();
  const cum = [0];
  for (const s of sim.segs) cum.push(cum[cum.length - 1] + segLength(s));
  const toggles = [];
  sim.segs.forEach((s, i) => { if (s.toggle >= 0) toggles.push({ k: s.toggle, d: cum[i] + segLength(s) / 2 }); });
  run = { ...sim, cum, toggles, total: cum[cum.length - 1], dist: 0, coinsTaken: new Set(), chugT: 0, endT: 0, ended: false };
  mode = 'run';
  Sound.whistle();
  updateUI();
}

function stopRun() {
  if (mode === 'build') return;
  mode = 'build';
  run = null;
  particles = particles.filter((p) => p.kind === 'confetti');
  updateUI();
}

function finishRun() {
  mode = 'result';
  updateUI();
  const r = run;
  if (r.result === 'win') {
    const stars = Math.min(3, 1 + r.coinsTaken.size);
    save.stars[levelIndex] = Math.max(save.stars[levelIndex] || 0, stars);
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, levelIndex + 2));
    writeSave();
    const last = levelIndex === LEVELS.length - 1;
    const text = stars === 3 ? 'Alla mynt! Perfekt resa!' :
      'Tåget kom fram! Kan du hitta en väg som tar alla mynt?';
    const buttons = [{ label: 'Försök igen', alt: true, onClick: () => stopRun() }];
    if (!last) buttons.push({ label: 'Nästa bana ▶', onClick: () => loadLevel(levelIndex + 1) });
    else buttons.push({ label: 'Alla banor', onClick: () => showScreen('levels') });
    showOverlay({ icon: last ? '🏆' : '🎉', title: last && stars === 3 ? 'Du är tågmästare!' : 'Bra jobbat!', stars, text, buttons });
  } else {
    const msgs = {
      offmap: 'Tåget körde rakt ut från kartan!',
      nopiece: 'Rälsen tog slut. Lägg fler bitar!',
      obstacle: 'Tåget körde in i ett hinder!',
      mismatch: 'Spåren passar inte ihop. Prova att vrida en bit.',
      wrongside: 'Tåget måste komma in på stationen från andra hållet. Titta efter pilen!',
      tunnelside: 'Tåget körde in i berget! Spåret måste gå rakt in i tunnelöppningen.',
    };
    const isLoop = r.result === 'loop';
    showOverlay({
      icon: isLoop ? '🔄' : '💥',
      title: isLoop ? 'Runt, runt, runt…' : 'Krasch!',
      text: isLoop ? 'Tåget åker i cirkel och kommer aldrig fram.' : msgs[r.reason],
      buttons: [{ label: 'Bygg vidare', onClick: () => stopRun() }],
    });
  }
}

function updateRun(dt) {
  if (!run || mode !== 'run') return;
  if (!run.ended) {
    run.dist = Math.min(run.total, run.dist + TRAIN_SPEED * dt);
    // Coins: taken when the locomotive passes the middle of a coin cell
    for (let i = 0; i < run.segs.length; i++) {
      const s = run.segs[i];
      const mid = run.cum[i] + segLength(s) / 2;
      if (run.dist < mid) break;
      const c = cellAt(s.x, s.y);
      const idx = s.y * cols + s.x;
      if (c.coin && !run.coinsTaken.has(idx)) {
        run.coinsTaken.add(idx);
        Sound.coin();
        burst(s.x + 0.5, s.y + 0.5, 'spark', 14);
        updateUI();
      }
    }
    // Smoke from the chimney
    run.chugT -= dt;
    if (run.chugT <= 0) {
      run.chugT = 0.28;
      const p = poseAt(run.dist);
      if (!p.hidden) particles.push({ kind: 'smoke', x: p.x + Math.cos(p.ang) * 0.12, y: p.y + Math.sin(p.ang) * 0.12, vx: (Math.random() - 0.5) * 0.2, vy: -0.4, life: 1.2, max: 1.2, r: 0.08 });
      if (!p.hidden) Sound.chug();
    }
    if (run.dist >= run.total) {
      run.ended = true;
      if (run.result === 'win') { Sound.win(); burst(goalCell.x + 0.5, goalCell.y + 0.5, 'confetti', 60); }
      else if (run.result === 'crash') { Sound.crash(); shake = 0.5; burst(run.at.x, run.at.y, 'crash', 30); }
      else Sound.error();
    }
  } else {
    run.endT += dt;
    if (run.endT > 1.0) finishRun();
  }
}

// ---------- Particles ----------
function burst(x, y, kind, n) {
  const colors = ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6', '#e67e22'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 0.5 + Math.random() * 2;
    particles.push({
      kind, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === 'confetti' ? 1.5 : 0),
      life: 1 + Math.random() * 0.6, max: 1.6, r: kind === 'crash' ? 0.12 : 0.05,
      color: kind === 'spark' ? '#f9e79f' : kind === 'crash' ? (Math.random() < 0.5 ? '#7f8c8d' : '#f39c12') : colors[i % colors.length],
      rot: Math.random() * 6,
    });
  }
}
function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === 'confetti') { p.vy += 2.5 * dt; p.rot += dt * 8; }
    if (p.kind === 'spark' || p.kind === 'crash') { p.vx *= 0.94; p.vy *= 0.94; }
    if (p.kind === 'smoke') p.r += dt * 0.12;
  }
  particles = particles.filter((p) => p.life > 0);
}

// ---------- Drawing ----------
const PLAYER_STYLE = { sleeper: '#8d5a2b', rail: '#5d6d7e', railHi: '#d5dbdb' };
const FIXED_STYLE = { sleeper: '#7b7d7d', rail: '#424949', railHi: '#a6acaf' };

function drawRails(g, a, b, px, py, s, st) {
  const cx = px + s / 2, cy = py + s / 2;
  const gauge = s * 0.17, slLen = s * 0.3, slW = s * 0.09;
  g.lineCap = 'butt';
  if (b === opp(a)) {
    const horiz = a % 2 === 1;
    g.fillStyle = st.sleeper;
    for (let k = 0; k < 5; k++) {
      const t = (k + 0.5) / 5 * s;
      if (horiz) g.fillRect(px + t - slW / 2, cy - slLen, slW, slLen * 2);
      else g.fillRect(cx - slLen, py + t - slW / 2, slLen * 2, slW);
    }
    for (const [col, w] of [[st.rail, s * 0.07], [st.railHi, s * 0.025]]) {
      g.strokeStyle = col; g.lineWidth = w;
      g.beginPath();
      for (const off of [-gauge, gauge]) {
        if (horiz) { g.moveTo(px, cy + off); g.lineTo(px + s, cy + off); }
        else { g.moveTo(cx + off, py); g.lineTo(cx + off, py + s); }
      }
      g.stroke();
    }
    return;
  }
  // Curve: arc centred at the corner between side a and side b
  const kx = cx + (DX[a] + DX[b]) * s / 2, ky = cy + (DY[a] + DY[b]) * s / 2;
  const ea = { x: cx + DX[a] * s / 2, y: cy + DY[a] * s / 2 };
  const eb = { x: cx + DX[b] * s / 2, y: cy + DY[b] * s / 2 };
  const a0 = Math.atan2(ea.y - ky, ea.x - kx);
  let d = Math.atan2(eb.y - ky, eb.x - kx) - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const R = s / 2;
  g.strokeStyle = st.sleeper; g.lineWidth = slW;
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    const ang = a0 + d * (k + 0.5) / 4;
    g.moveTo(kx + Math.cos(ang) * (R - slLen), ky + Math.sin(ang) * (R - slLen));
    g.lineTo(kx + Math.cos(ang) * (R + slLen), ky + Math.sin(ang) * (R + slLen));
  }
  g.stroke();
  for (const [col, w] of [[st.rail, s * 0.07], [st.railHi, s * 0.025]]) {
    g.strokeStyle = col; g.lineWidth = w;
    for (const off of [-gauge, gauge]) {
      g.beginPath();
      g.arc(kx, ky, R + off, a0, a0 + d, d < 0);
      g.stroke();
    }
  }
}

function drawPiece(g, p, px, py, s, st) {
  for (const [a, b] of connections(p)) drawRails(g, a, b, px, py, s, st);
}

function drawTerrain(c, px, py) {
  const s = CS;
  // Grass base with a soft checker
  ctx.fillStyle = (c.x + c.y) % 2 ? '#8fc757' : '#97cd5f';
  ctx.fillRect(px, py, s, s);
  if (c.terrain === 'grass' && !c.fixed && !c.station && c.seed > 0.55) {
    // little flowers
    const fx = px + s * (0.2 + c.seed * 0.6), fy = py + s * (0.2 + hash(c.seed * 9) * 0.6);
    ctx.fillStyle = c.seed > 0.8 ? '#fff' : '#f7dc6f';
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2;
      ctx.beginPath(); ctx.arc(fx + Math.cos(a) * s * 0.03, fy + Math.sin(a) * s * 0.03, s * 0.022, 0, 7); ctx.fill();
    }
  }
  if (c.terrain === 'water') {
    ctx.fillStyle = '#4fa3e0';
    ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      const wy = py + s * (0.25 + k * 0.25), off = Math.sin(time * 2 + k + c.x) * s * 0.08;
      ctx.beginPath();
      ctx.moveTo(px + s * 0.15 + off, wy);
      ctx.quadraticCurveTo(px + s * 0.3 + off, wy - s * 0.06, px + s * 0.45 + off, wy);
      ctx.stroke();
    }
  }
  if (c.terrain === 'rock') {
    ctx.fillStyle = '#7f8c8d';
    ctx.beginPath(); ctx.ellipse(px + s * 0.45, py + s * 0.58, s * 0.34, s * 0.26, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#95a5a6';
    ctx.beginPath(); ctx.ellipse(px + s * 0.62, py + s * 0.42, s * 0.22, s * 0.18, 0.3, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.ellipse(px + s * 0.38, py + s * 0.48, s * 0.1, s * 0.05, -0.4, 0, 7); ctx.fill();
  }
  if (c.terrain === 'tree') {
    ctx.fillStyle = 'rgba(0,0,0,.15)';
    ctx.beginPath(); ctx.ellipse(px + s * 0.5, py + s * 0.82, s * 0.3, s * 0.08, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#6e4b2a';
    ctx.fillRect(px + s * 0.45, py + s * 0.55, s * 0.1, s * 0.28);
    ctx.fillStyle = '#27ae60';
    ctx.beginPath(); ctx.arc(px + s * 0.5, py + s * 0.4, s * 0.27, 0, 7); ctx.fill();
    ctx.fillStyle = '#2ecc71';
    ctx.beginPath(); ctx.arc(px + s * 0.42, py + s * 0.33, s * 0.15, 0, 7); ctx.fill();
  }
}

function drawStation(c, px, py) {
  const s = CS;
  const isStart = c.station === 'start';
  const dir = isStart ? startDir : goalSide;
  // Track through the station
  drawRails(ctx, dir, opp(dir), px, py, s, FIXED_STYLE);
  // Platform + house on the side of the track
  const horiz = dir % 2 === 1;
  ctx.save();
  ctx.translate(px + s / 2, py + s / 2);
  if (!horiz) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = '#d5d8dc';
  ctx.fillRect(-s * 0.48, -s * 0.48, s * 0.96, s * 0.2);
  ctx.fillStyle = isStart ? '#f5cba7' : '#aed6f1';
  ctx.fillRect(-s * 0.22, -s * 0.5, s * 0.44, s * 0.16);
  ctx.restore();
  // Flag
  const fx = px + s * 0.82, fy = py + s * 0.1;
  ctx.strokeStyle = '#333'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy + s * 0.32); ctx.stroke();
  if (isStart) {
    ctx.fillStyle = '#27ae60';
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx - s * 0.2, fy + s * 0.07); ctx.lineTo(fx, fy + s * 0.14); ctx.fill();
  } else {
    const q = s * 0.06;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#fff' : '#222';
      ctx.fillRect(fx - q * (i + 1), fy + q * j, q, q);
    }
  }
  // Arrow showing the direction in/out of the station
  const e = edgePoint(c.x, c.y, isStart ? startDir : goalSide);
  const ang = isStart ? Math.atan2(DY[startDir], DX[startDir]) : Math.atan2(-DY[goalSide], -DX[goalSide]);
  const ax = e.x * s - Math.cos(ang) * s * (isStart ? 0.12 : -0.12);
  const ay = e.y * s - Math.sin(ang) * s * (isStart ? 0.12 : -0.12);
  const pulse = 1 + Math.sin(time * 4) * 0.12;
  ctx.save();
  ctx.translate(ax, ay); ctx.rotate(ang); ctx.scale(pulse, pulse);
  ctx.fillStyle = isStart ? '#27ae60' : '#e74c3c';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(s * 0.12, 0); ctx.lineTo(-s * 0.06, -s * 0.1); ctx.lineTo(-s * 0.06, s * 0.1); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawSwitch(c, px, py) {
  const sw = switches.get(c.y * cols + c.x);
  const s = CS;
  const state = switchState(sw.k);
  const active = state ? sw.b : sw.a, idle = state ? sw.a : sw.b;
  ctx.fillStyle = 'rgba(0,0,0,.12)';
  ctx.fillRect(px + 3, py + 3, s - 6, s - 6);
  if (sw.merge) {
    drawRails(ctx, sw.stem, sw.a, px, py, s, FIXED_STYLE);
    drawRails(ctx, sw.stem, sw.b, px, py, s, FIXED_STYLE);
    return;
  }
  ctx.globalAlpha = 0.35;
  drawRails(ctx, sw.stem, idle, px, py, s, FIXED_STYLE);
  ctx.globalAlpha = 1;
  drawRails(ctx, sw.stem, active, px, py, s, FIXED_STYLE);
  // Yellow arrow on the active branch: where the train goes next time it comes from the stem
  const e = edgePoint(c.x, c.y, active);
  const ang = Math.atan2(DY[active], DX[active]);
  ctx.save();
  ctx.translate(e.x * s - DX[active] * s * 0.2, e.y * s - DY[active] * s * 0.2);
  ctx.rotate(ang);
  ctx.fillStyle = '#f1c40f'; ctx.strokeStyle = '#7d6608'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(s * 0.13, 0); ctx.lineTo(-s * 0.07, -s * 0.12); ctx.lineTo(-s * 0.07, s * 0.12); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawPortalBase(c, px, py) {
  const pt = portals.get(c.y * cols + c.x);
  const s = CS;
  ctx.save();
  const sx = px + (DX[pt.side] > 0 ? s * 0.6 : 0), sy = py + (DY[pt.side] > 0 ? s * 0.6 : 0);
  ctx.beginPath();
  ctx.rect(sx, sy, DX[pt.side] ? s * 0.4 : s, DY[pt.side] ? s * 0.4 : s);
  ctx.clip();
  drawRails(ctx, pt.side, opp(pt.side), px, py, s, FIXED_STYLE);
  ctx.restore();
}

// Tunnel portal, part 2: the hill with the opening (drawn over the train, so it disappears inside)
function drawPortalHill(c, px, py) {
  const pt = portals.get(c.y * cols + c.x);
  const s = CS;
  ctx.save();
  ctx.translate(px + s / 2, py + s / 2);
  ctx.rotate(Math.atan2(DY[pt.side], DX[pt.side]) - Math.PI); // local -x now points to the open side
  ctx.fillStyle = '#8d6e63';
  ctx.beginPath();
  ctx.moveTo(-s * 0.28, -s * 0.48);
  ctx.quadraticCurveTo(s * 0.55, -s * 0.6, s * 0.5, 0);
  ctx.quadraticCurveTo(s * 0.55, s * 0.6, -s * 0.28, s * 0.48);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a1887f';
  ctx.beginPath(); ctx.ellipse(s * 0.1, -s * 0.15, s * 0.22, s * 0.14, 0.4, 0, 7); ctx.fill();
  ctx.fillStyle = '#6aa84f';
  ctx.beginPath(); ctx.ellipse(s * 0.18, -s * 0.05, s * 0.18, s * 0.1, 0.2, 0, 7); ctx.fill();
  // opening with coloured rim (same colour = connected tunnels)
  ctx.fillStyle = '#1c1c1c';
  ctx.strokeStyle = pt.color; ctx.lineWidth = s * 0.07;
  ctx.beginPath(); ctx.ellipse(-s * 0.28, 0, s * 0.09, s * 0.27, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawCoin(cx, cy, k) {
  const s = CS;
  const bob = Math.sin(time * 3 + k) * s * 0.04;
  const sq = Math.abs(Math.cos(time * 2 + k)) * 0.6 + 0.4; // spinning
  ctx.save();
  ctx.translate(cx, cy + bob);
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.beginPath(); ctx.ellipse(0, s * 0.2 - bob, s * 0.12, s * 0.04, 0, 0, 7); ctx.fill();
  ctx.scale(sq, 1);
  ctx.fillStyle = '#f1c40f'; ctx.strokeStyle = '#b7950b'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, s * 0.14, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f9e79f';
  ctx.beginPath(); ctx.arc(-s * 0.04, -s * 0.04, s * 0.04, 0, 7); ctx.fill();
  ctx.restore();
}

function drawCar(d, kind, color) {
  const p = poseAt(d);
  if (p.hidden) return;
  const s = CS;
  ctx.save();
  ctx.translate(p.x * s, p.y * s);
  ctx.rotate(p.ang);
  const len = s * 0.62, wid = s * 0.38;
  ctx.fillStyle = 'rgba(0,0,0,.2)';
  ctx.fillRect(-len / 2 + 3, -wid / 2 + 4, len, wid);
  if (kind === 'loco') {
    ctx.fillStyle = '#c0392b';
    roundRect(-len / 2, -wid / 2, len, wid, s * 0.06); ctx.fill();
    ctx.fillStyle = '#2c3e50';
    roundRect(-len / 2, -wid / 2, len * 0.38, wid, s * 0.05); ctx.fill();          // cab
    ctx.fillStyle = '#85c1e9';
    ctx.fillRect(-len / 2 + len * 0.08, -wid * 0.3, len * 0.2, wid * 0.6);        // window
    ctx.fillStyle = '#34495e';
    ctx.beginPath(); ctx.arc(len * 0.25, 0, wid * 0.22, 0, 7); ctx.fill();        // chimney
    ctx.fillStyle = '#f7dc6f';
    ctx.beginPath(); ctx.arc(len / 2, 0, wid * 0.13, 0, 7); ctx.fill();           // lamp
  } else {
    ctx.fillStyle = color;
    roundRect(-len / 2, -wid / 2, len, wid, s * 0.06); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.fillRect(-len / 2 + 4, -wid / 2 + 4, len - 8, wid * 0.25);
  }
  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTrain() {
  const d = run ? run.dist : 0;
  if (!run) {
    // Waiting at the start station: only the locomotive is inside the board
    run = { segs: [{ x: startCell.x, y: startCell.y, from: opp(startDir), to: startDir, kind: 'start' }], cum: [0, 0.5], total: 0.5 };
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, cols * CS, rows * CS); ctx.clip();
    drawCar(-CAR_GAP * 2, 'wagon', '#2980b9');
    drawCar(-CAR_GAP, 'wagon', '#f39c12');
    drawCar(0, 'loco');
    ctx.restore();
    run = null;
    return;
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, cols * CS, rows * CS); ctx.clip();
  drawCar(d - CAR_GAP * 2, 'wagon', '#2980b9');
  drawCar(d - CAR_GAP, 'wagon', '#f39c12');
  drawCar(d, 'loco');
  ctx.restore();
}

function draw() {
  const s = CS;
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);
  ctx.clearRect(-20, -20, cols * s + 40, rows * s + 40);

  // Terrain
  for (const c of cells) drawTerrain(c, c.x * s, c.y * s);
  // Faint grid in build mode
  if (mode === 'build') {
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < cols; x++) { ctx.moveTo(x * s + 0.5, 0); ctx.lineTo(x * s + 0.5, rows * s); }
    for (let y = 1; y < rows; y++) { ctx.moveTo(0, y * s + 0.5); ctx.lineTo(cols * s, y * s + 0.5); }
    ctx.stroke();
  }
  // Track
  for (const c of cells) {
    const px = c.x * s, py = c.y * s;
    if (c.fixed) {
      ctx.fillStyle = 'rgba(0,0,0,.12)';
      ctx.fillRect(px + 3, py + 3, s - 6, s - 6);
      drawPiece(ctx, c.fixed, px, py, s, FIXED_STYLE);
    }
    const p = placed.get(c.y * cols + c.x);
    if (p) {
      if (c.terrain === 'water') {
        // bridge deck
        const horiz = p.o === 1;
        ctx.fillStyle = '#a0703c';
        if (horiz) ctx.fillRect(px, py + s * 0.22, s, s * 0.56); else ctx.fillRect(px + s * 0.22, py, s * 0.56, s);
        ctx.fillStyle = '#6e4b2a';
        if (horiz) { ctx.fillRect(px, py + s * 0.2, s, 4); ctx.fillRect(px, py + s * 0.78 - 4, s, 4); }
        else { ctx.fillRect(px + s * 0.2, py, 4, s); ctx.fillRect(px + s * 0.78 - 4, py, 4, s); }
      }
      drawPiece(ctx, p, px, py, s, PLAYER_STYLE);
    }
    if (c.station) drawStation(c, px, py);
    if (c.sw) drawSwitch(c, px, py);
    if (c.portal) drawPortalBase(c, px, py);
  }
  // Coins
  cells.forEach((c, i) => {
    if (c.coin && !(run && run.coinsTaken.has(i))) drawCoin(c.x * s + s / 2, c.y * s + s / 2, i);
  });
  // Hover / ghost piece
  if (mode === 'build' && hover) {
    const c = cellAt(hover.x, hover.y);
    const px = c.x * s, py = c.y * s;
    const p = placed.get(c.y * cols + c.x);
    if (p) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.strokeRect(px + 2, py + 2, s - 4, s - 4);
    } else if (canBuildOn(c)) {
      const ok = leftCount(selected) > 0 && (c.terrain !== 'water' || selected === 'straight');
      ctx.globalAlpha = 0.5;
      drawPiece(ctx, { type: selected, o: ghostO[selected] }, px, py, s, ok ? PLAYER_STYLE : { sleeper: '#c0392b', rail: '#922b21', railHi: '#f1948a' });
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ok ? 'rgba(255,255,255,.8)' : 'rgba(231,76,60,.9)'; ctx.lineWidth = 2;
      ctx.strokeRect(px + 2, py + 2, s - 4, s - 4);
    }
  }
  if (errorFlash) {
    const c = cells[errorFlash.idx];
    ctx.fillStyle = `rgba(231,76,60,${errorFlash.t})`;
    ctx.fillRect(c.x * s, c.y * s, s, s);
  }
  // Train, then tunnel hills on top so the train disappears into them
  drawTrain();
  for (const c of cells) if (c.portal) drawPortalHill(c, c.x * s, c.y * s);
  // Crash marker
  if (run && run.ended && run.result === 'crash') {
    const x = run.at.x * s, y = run.at.y * s;
    ctx.font = `${Math.floor(s * 0.5)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('💥', x, y);
  }
  // Particles
  for (const p of particles) {
    const a = Math.max(0, p.life / p.max);
    if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(236,240,241,${a * 0.8})`;
      ctx.beginPath(); ctx.arc(p.x * s, p.y * s, p.r * s, 0, 7); ctx.fill();
    } else if (p.kind === 'confetti') {
      ctx.save(); ctx.translate(p.x * s, p.y * s); ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, a * 2);
      ctx.fillStyle = p.color; ctx.fillRect(-4, -2, 8, 4);
      ctx.restore();
    } else {
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x * s, p.y * s, p.r * s, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

// ---------- Main loop ----------
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  time += dt;
  if (shake > 0) shake = Math.max(0, shake - dt);
  if (errorFlash) { errorFlash.t -= dt; if (errorFlash.t <= 0) errorFlash = null; }
  if (L && !$('gameScreen').classList.contains('hidden')) {
    updateRun(dt);
    updateParticles(dt);
    draw();
  }
  requestAnimationFrame(frame);
}

// ---------- Start ----------
$('btnSound').textContent = save.sound ? '🔊' : '🔇';
showScreen('levels');
requestAnimationFrame(frame);
