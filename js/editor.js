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
// Own levels live in their own localStorage key and never give shop coins or stars in
// the main save (otherwise a level full of coins would buy the whole shop).

const MY_KEY = 'tagbanan-egna-v1';
const ED_MIN = { cols: 4, rows: 3 }, ED_MAX = { cols: 12, rows: 9 };
const MAX_TUNNELS = 4;
const SIDES = ['N', 'E', 'S', 'W'];
const TRACK_CYCLE = ['-', '|', '1', '2', '3', '4', '+']; // locked track shapes, in tap order
const ED_CHARS = /^[.#T~cABO\-|+1234]+$/;

const ED_TOOLS = [
  { id: 'grass', name: 'Gräs', hint: 'Gräs suddar bort det som står på rutan.' },
  { id: 'rock', name: 'Sten', hint: 'Stenar stoppar tåget. Dra för att rita flera.' },
  { id: 'tree', name: 'Träd', hint: 'Träd stoppar tåget. Dra för att rita flera.' },
  { id: 'water', name: 'Vatten', hint: 'På vatten kan man bara bygga broar.' },
  { id: 'coin', name: 'Mynt', hint: 'Tryck på ett mynt igen för att ta bort det.' },
  { id: 'start', name: 'Start', hint: 'Tåget startar här. Tryck på starten igen för att vrida den.' },
  { id: 'goal', name: 'Mål', hint: 'Pilen visar varifrån tåget ska komma. Tryck igen för att vrida.' },
  { id: 'tunnel', name: 'Tunnel', hint: 'Lägg två öppningar: tåget åker in i den ena och ut ur den andra. Tryck igen för att vrida.' },
  { id: 'track', name: 'Grått spår', hint: 'Grått spår kan ingen flytta. Tryck igen för att byta form.' },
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
    if (Array.isArray(list)) return list.filter((lv) => lv && Array.isArray(lv.map) && lv.map.length);
  } catch (e) { /* ignore */ }
  return [];
}
function saveMyLevels() {
  try { localStorage.setItem(MY_KEY, JSON.stringify(myLevels)); } catch (e) { /* ignore */ }
}

// ---------- Level definitions for the game ----------
// While editing: half-built tunnels included, no pieces.
const editDef = (lv) => ({ id: lv.id, name: lv.name, map: lv.map, start: lv.start, goal: lv.goal, tunnels: lv.tunnels, inv: {} });
const playDef = (lv, inv) => ({ ...editDef(lv), tunnels: lv.tunnels.filter((t) => t.length === 2), inv });

const chAt = (lv, x, y) => lv.map[y][x];
const inMap = (lv, x, y) => x >= 0 && y >= 0 && y < lv.map.length && x < lv.map[0].length;
function setCh(lv, x, y, ch) {
  const row = lv.map[y];
  lv.map[y] = row.slice(0, x) + ch + row.slice(x + 1);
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
  const lv = { id: 'egen-' + Date.now().toString(36), name: newLevelName(), map, start: 'E', goal: 'W', tunnels: [], inv: null, best: 0 };
  setCh(lv, 0, 2, 'A');
  setCh(lv, cols - 1, 2, 'B');
  return lv;
}

const copyLevel = (lv) => JSON.parse(JSON.stringify(lv));
// The puzzle itself (what a player solves): a change here makes old stars meaningless
const puzzleKey = (lv) => JSON.stringify([lv.map, lv.start, lv.goal, lv.tunnels, lv.inv]);

// Put the tested working copy into "Mina banor" (replacing the old version)
function saveDraft() {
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

// Remove whatever stands on a cell (and its half of a tunnel), leaving grass
function clearCell(lv, x, y) {
  if (chAt(lv, x, y) === 'O') {
    for (const t of lv.tunnels) {
      const k = t.findIndex(([tx, ty]) => tx === x && ty === y);
      if (k >= 0) t.splice(k, 1);
    }
    lv.tunnels = lv.tunnels.filter((t) => t.length > 0);
  }
  setCh(lv, x, y, '.');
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
  return false;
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
  if (paint(c, false)) { Sound.place(); edChanged(); }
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
  lv.map = Array.from({ length: nr }, (_, y) => (y < rows0 ? lv.map[y] : '').padEnd(nc, '.').slice(0, nc));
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
    drawTreeBase(g, 0, 0, s); drawCanopy(g, 0.5, 0, 0, s, th);
  } else if (id === 'water') {
    const wg = g.createLinearGradient(0, 0, s, s);
    wg.addColorStop(0, th.water[0]); wg.addColorStop(1, th.water[1]);
    g.fillStyle = wg; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 4; g.lineCap = 'round';
    for (const [x, y] of [[18, 30], [46, 54], [22, 76]]) {
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 6, x + 20, y); g.quadraticCurveTo(x + 30, y + 6, x + 40, y); g.stroke();
    }
  } else if (id === 'coin') {
    g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.ellipse(52, 56, 26, 26, 0, 0, 7); g.fill();
    const cg = g.createRadialGradient(40, 38, 4, 48, 48, 28);
    cg.addColorStop(0, '#fff6c2'); cg.addColorStop(0.5, '#f4d03f'); cg.addColorStop(1, '#b7950b');
    g.fillStyle = cg; g.beginPath(); g.arc(48, 48, 26, 0, 7); g.fill();
    g.strokeStyle = '#9a7d0a'; g.lineWidth = 3; g.beginPath(); g.arc(48, 48, 18, 0, 7); g.stroke();
  } else if (id === 'start' || id === 'goal') {
    drawTrack(g, [[E, W]], 0, 0, s, STYLES.fixed);
    const rc = id === 'start' ? ['#e8705f', '#a93226'] : ['#6fb3e0', '#1f618d'];
    g.fillStyle = '#e4dfd5'; g.fillRect(4, 6, 88, 16);
    g.fillStyle = rc[0]; g.fillRect(22, 4, 52, 9); g.fillStyle = rc[1]; g.fillRect(22, 13, 52, 9);
    if (id === 'start') arrow(76, 48, 0, '#27ae60');
    else arrow(16, 48, 0, '#e74c3c');
  } else if (id === 'tunnel') {
    drawTrack(g, [[E, W]], 0, 0, s, STYLES.fixed);
    const hg = g.createRadialGradient(58, 30, 6, 62, 48, 50);
    hg.addColorStop(0, '#c9a98c'); hg.addColorStop(0.5, '#8d6e63'); hg.addColorStop(1, '#4e342e');
    g.fillStyle = hg;
    g.beginPath(); g.moveTo(36, 0); g.quadraticCurveTo(118, -10, 96, 48); g.quadraticCurveTo(118, 106, 36, 96); g.closePath(); g.fill();
    g.fillStyle = '#a7a29a'; g.beginPath(); g.ellipse(38, 48, 12, 30, 0, 0, 7); g.fill();
    g.fillStyle = '#111'; g.beginPath(); g.ellipse(38, 48, 7, 22, 0, 0, 7); g.fill();
  } else if (id === 'track') {
    drawTrack(g, [[S, E]], 0, 0, s, STYLES.fixed);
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
    b.addEventListener('click', () => { Sound.init(); edTool = t.id; Sound.rotate(); edUpdate(); });
    box.appendChild(b);
  }
}

let edHintText = null; // a one-off message shown instead of the tool hint
function edHint(text) { edHintText = text; edUpdate(); }

function edUpdate() {
  for (const b of document.querySelectorAll('.tool-btn')) b.classList.toggle('selected', b.dataset.tool === edTool);
  const tool = ED_TOOLS.find((t) => t.id === edTool);
  $('edHint').textContent = edHintText || tool.hint;
  edHintText = null;
  $('edW').textContent = draft.map[0].length;
  $('edH').textContent = draft.map.length;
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
  return null;
}

function startTest() {
  const problem = editProblem(draft);
  if (problem) {
    Sound.error();
    showOverlay({ icon: '🤔', title: 'Inte riktigt klar', text: problem, buttons: [{ label: 'OK', onClick: () => {} }] });
    return;
  }
  const water = draft.map.some((row) => row.includes('~'));
  const unlimited = { straight: 99, curve: 99, cross: 99, woodBridge: water ? 99 : 0 };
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
  for (const s of r.segs) {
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
    woodBridge: ['träbro', 'träbroar'], steelBridge: ['stålbro', 'stålbroar'] };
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
      extra: 'Nu kan du spara banan.',
      buttons: [
        { label: 'Ändra mer', alt: true, onClick: () => backToEdit() },
        { label: '💾 Spara', onClick: () => saveDraft() },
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
const THUMB_COLORS = { '.': '#9ccc65', c: '#9ccc65', '#': '#95a5a6', T: '#2e7d32', '~': '#3f97d8', A: '#e8705f', B: '#5dade2', O: '#8d6e63' };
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
  const name = (typeof d.n === 'string' ? d.n.trim().slice(0, 24) : '') || 'Kompisens bana';
  const lv = { name, map: map.slice(), start: d.s, goal: d.g, tunnels: tunnels.map((t) => t.map((e) => e.slice())), inv };
  if (editProblem(lv)) return null;
  return lv;
}

function shareLink(lv) {
  return location.href.split(/[?#]/)[0] + '?bana=' + encodeLevel(lv);
}

function shareLevel(lv) {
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
    text: `Skicka länken till en kompis, så kan hen spela "${lv.name}".`,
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
  const same = (m) => JSON.stringify([m.name, m.map, m.start, m.goal, m.tunnels, m.inv]) ===
    JSON.stringify([lv.name, lv.map, lv.start, lv.goal, lv.tunnels, lv.inv]);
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
for (const b of document.querySelectorAll('[data-size]')) {
  b.addEventListener('click', () => {
    const [dc, dr] = b.dataset.size.split(',').map(Number);
    resizeDraft(dc, dr);
  });
}

const sharedCode = new URLSearchParams(location.search).get('bana');
if (sharedCode) openSharedLink(sharedCode);
