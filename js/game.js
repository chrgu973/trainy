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
// A signal is a straight piece where the train stops in the middle and waits WAIT_T.
// Switches the player places: ySwitch (two curves out of the stem) and sideSwitch (straight on
// and a curve). o = 2 * shape + first: the shape gives the stem side (and for the side switch
// which way the curve goes), `first` which branch the first train from the stem takes; after
// that the branches take turns, like the fixed switches. A train from a branch goes to the stem.
const PIECE_TYPES = ['straight', 'curve', 'cross', 'woodBridge', 'steelBridge', 'stoneBridge', 'signal', 'ySwitch', 'sideSwitch'];
const PIECE_NAMES = { straight: 'Rak', curve: 'Kurva', cross: 'Korsning', woodBridge: 'Träbro', steelBridge: 'Stålbro', stoneBridge: 'Stenbro', signal: 'Signal',
  ySwitch: 'Y-växel', sideSwitch: 'Växel' };
const ORIENTS = { straight: 2, curve: 4, cross: 1, woodBridge: 2, steelBridge: 2, stoneBridge: 2, signal: 2, ySwitch: 8, sideSwitch: 16 };
const isSwitchPiece = (t) => t === 'ySwitch' || t === 'sideSwitch';
// { stem, a, b } of a placed switch: a = the branch the first train from the stem takes
function pieceSwitch(p) {
  if (p.type === 'ySwitch') {
    const stem = p.o >> 1, l = (stem + 1) % 4, r = (stem + 3) % 4;
    return p.o & 1 ? { stem, a: r, b: l } : { stem, a: l, b: r };
  }
  const stem = (p.o >> 1) & 3, curve = p.o >> 3 ? (stem + 3) % 4 : (stem + 1) % 4, straight = (stem + 2) % 4;
  return p.o & 1 ? { stem, a: curve, b: straight } : { stem, a: straight, b: curve };
}
// Bridges are straight pieces that go only on water (and water takes only bridges).
// The value is the heaviest train the bridge carries. Train weight = 1 (loco) + wagons + load.
const BRIDGE_MAX = { woodBridge: 3, steelBridge: 6 };
// A stone bridge carries any train, but only once: it crumbles behind the first train that
// crosses it, and a train that comes back there falls into the lava (or water).
const isBridge = (t) => t in BRIDGE_MAX || t === 'stoneBridge';
// High ground (the level's `high` layer) is reached only by ramps. Going up a ramp the
// locomotive pulls a train of at most this weight; going down any train is fine.
const CLIMB_MAX = 4;

const TRAIN_SPEED = 2.0;   // cells per second
const CAR_GAP = 0.72;      // distance between car centres (cells)
// Test levels (js/testlevels.js, listed in .gitignore so it is never published) open with
// index.html?test on the local copy. They replace the level list, all are open and they have
// their own save, so they never mix with the real levels. Without the file ?test does nothing.
const TEST_MODE = typeof TEST_LEVELS !== 'undefined';
if (TEST_MODE) LEVELS.splice(0, LEVELS.length, ...TEST_LEVELS);
const SAVE_KEY = TEST_MODE ? 'tagbanan-test-v1' : 'tagbanan-save-v1';

// ---------- Track geometry ----------
// straight o: 0 = N-S, 1 = E-W. curve o: connects side o and side o+1. cross: both straights.
function connections(p) {
  if (isSwitchPiece(p.type)) { const sw = pieceSwitch(p); return [[sw.stem, sw.a], [sw.stem, sw.b]]; }
  if (p.type === 'straight' || p.type === 'signal' || isBridge(p.type)) return [[p.o, p.o + 2]];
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

// ---------- Train look ----------
// Loco c = [light, mid, dark, cab]; wagons use the wagon palettes in turn along the train.
// (The shop that let players buy other colours and themes is removed; it will be rebuilt later.)
const WAGON_PAL = {
  orange: ['#ffd27a', '#f39c12', '#7e5109', '#9c640c'], blue: ['#8cc9f0', '#2e86c1', '#154360', '#1b4f72'],
  green: ['#a9eea0', '#2ecc71', '#145a32', '#1d8348'], yellow: ['#fff3a0', '#f4d03f', '#7d6608', '#9a7d0a'],
  pink: ['#ffc4dd', '#f06292', '#7a1f45', '#a93266'], purple: ['#d7b4f0', '#9b59b6', '#4a235a', '#6c3483'],
  red: ['#ff9f94', '#e74c3c', '#78281f', '#922b21'], white: ['#ffffff', '#eef1f2', '#99a3a4', '#b3b6b7'],
  gold: ['#fff6c2', '#e2b41c', '#7a5a00', '#8a6d10'], silver: ['#ffffff', '#bdc3c7', '#5d6d7e', '#7f8c8d'],
};
const LOOK = { loco: ['#ff8a75', '#d63c2a', '#6e1a12', '#7b241c'], wagons: ['orange', 'blue'], smoke: [255, 255, 255] };
// The settings of the worlds (only the look changes, never the rules). Besides the colours:
// tree = how a tree (T) looks, rock = boulder colours, hill = tunnel hill colours, bush =
// bushes on it, flowers/leaves/tufts/pebbles/craters = what lies on free ground, specks =
// dust instead of grass blades, chasm = water is a glowing crevasse (bridges still go over
// it), air = what moves above the board, page = background of the page around the board.
const ROCK_GREY = ['#d5dadd', '#98a2a8', '#5d676d'];
const THEMES = {
  summer: { ground: ['#a6da72', '#7cbd4d'], blades: ['rgba(60,120,40,.45)', 'rgba(210,240,160,.5)'], flowers: true,
    water: ['#3f97d8', '#2a6fae'], bank: '#d8c99b', canopy: ['#9be36b', '#3fa34d', '#1f6b2e'], high: 'rgba(255,250,185,.3)', bevel: ['rgba(255,255,215,.75)', 'rgba(45,80,20,.42)'],
    tree: 'round', rock: ROCK_GREY, hill: ['#b5e58a', '#6fb64f', '#3d7a2e'], bush: ['#4f9a3a', '#7cc75a'], air: ['clouds', 'butterflies', 'birds'] },
  autumn: { ground: ['#c7c26a', '#9fa448'], blades: ['rgba(110,100,40,.45)', 'rgba(240,225,150,.5)'], leaves: true,
    water: ['#3b86c0', '#285f94'], bank: '#cdb98a', canopy: ['#ffd36b', '#e67e22', '#a04000'], high: 'rgba(255,240,185,.3)', bevel: ['rgba(255,250,210,.75)', 'rgba(90,70,20,.42)'],
    tree: 'round', rock: ROCK_GREY, hill: ['#d9d27e', '#aaa24c', '#6e6a2a'], bush: ['#c0561c', '#f0a04b'], air: ['clouds', 'leaves', 'birds'], page: 'autumn' },
  savanna: { ground: ['#e8cf7a', '#caa650'], blades: ['rgba(140,100,30,.5)', 'rgba(255,240,170,.65)'], tufts: true,
    water: ['#6aa6b0', '#3f7686'], bank: '#9c7a4c', canopy: ['#b5cf6a', '#6f8f2a', '#3d5a14'], high: 'rgba(255,245,200,.3)', bevel: ['rgba(255,250,215,.75)', 'rgba(110,80,25,.42)'],
    tree: 'acacia', rock: ['#e6d6bf', '#b39c7c', '#6e5a42'], hill: ['#efd88e', '#c9a24a', '#8a6a2a'], bush: ['#6b8e23', '#9ab84a'], air: ['clouds', 'zebras', 'birds'], page: 'savanna' },
  winter: { ground: ['#f7fbff', '#d9e6f0'], blades: ['rgba(150,180,205,.35)', 'rgba(255,255,255,.9)'], snow: true, ice: true,
    water: ['#5e9ccc', '#33689a'], bank: '#eef4f8', canopy: ['#7fb48a', '#2e6b4a', '#173d2b'], high: 'rgba(255,255,255,.55)', bevel: ['rgba(255,255,255,.95)', 'rgba(80,105,135,.38)'],
    tree: 'spruce', rock: ROCK_GREY, hill: ['#ffffff', '#e3ecf4', '#9fb3c4'], bush: ['#f4f8fb', '#ffffff'], air: ['clouds', 'snow', 'birds'], page: 'winter' },
  desert: { ground: ['#f6d49a', '#e0ac68'], blades: ['rgba(150,105,45,.35)', 'rgba(255,245,215,.5)'], pebbles: true,
    water: ['#3cc0c8', '#1f8fa4'], bank: '#8fbf5a', canopy: ['#9be36b', '#3fa34d', '#1f6b2e'], high: 'rgba(255,240,200,.3)', bevel: ['rgba(255,245,215,.75)', 'rgba(120,70,20,.42)'],
    tree: 'cactus', rock: ['#f7c49a', '#d9824f', '#8c4a26'], hill: ['#f9dcaa', '#e0ad6c', '#a8743a'], bush: ['#7a9a3a', '#a6c45a'], air: ['clouds', 'tumbleweed', 'birds'], page: 'desert' },
  moon: { ground: ['#d4d5db', '#9c9eaa'], blades: ['rgba(70,70,90,.35)', 'rgba(255,255,255,.55)'], craters: true, specks: true, chasm: true,
    water: ['#2b1f4a', '#0d0a1c'], bank: '#6d6f7c', canopy: ['#9be36b', '#3fa34d', '#1f6b2e'], high: 'rgba(255,255,255,.28)', bevel: ['rgba(255,255,255,.8)', 'rgba(40,40,60,.45)'],
    tree: 'dome', rock: ['#e6e6ec', '#a5a6b1', '#575864'], hill: ['#e2e3e8', '#b3b4bf', '#717381'], bush: ['#8c8e9a', '#c9cad2'], air: [], page: 'moon' },
  // Storstaden at dusk: paved squares, rocks are buildings (roofs seen from above, lit
  // skylights), trees are street trees in iron grates, water is a canal
  city: { ground: ['#c9c2b8', '#a39b92'], blades: ['rgba(70,60,55,.3)', 'rgba(255,250,240,.45)'], specks: true, paving: true, dusk: true,
    water: ['#3f7f95', '#24546a'], bank: '#d9d2c6', canopy: ['#8fd36b', '#3f9a4d', '#1f5f2e'], high: 'rgba(255,245,230,.3)', bevel: ['rgba(255,250,240,.75)', 'rgba(60,50,45,.45)'],
    tree: 'street', rock: ROCK_GREY, hill: ['#a9d98a', '#6faa55', '#3f6f33'], bush: ['#4f8a3a', '#7cc75a'], air: ['clouds', 'birds'], page: 'city' },
  // Vulkanen: dark basalt with glowing cracks, the water is flowing lava, trees are small
  // smoking volcanoes; embers rise and ash drifts down
  lava: { ground: ['#5f4d48', '#3b2f2c'], blades: ['rgba(25,15,12,.5)', 'rgba(255,170,110,.3)'], specks: true, cracks: true, lava: true,
    water: ['#ffbe3c', '#e4480f'], bank: '#2a1f1d', canopy: ['#9be36b', '#3fa34d', '#1f6b2e'], high: 'rgba(255,215,190,.13)', bevel: ['rgba(255,225,200,.55)', 'rgba(25,10,5,.5)'],
    tree: 'cone', rock: ['#7d6d68', '#54453f', '#2a201d'], hill: ['#7d6760', '#584740', '#352a27'], bush: ['#3d302d', '#5a4842'], air: ['embers', 'ash'], page: 'lava' },
};
// The setting of the level on screen: its world (own levels are always in Sommarängen)
const theme = () => THEMES[(!custom && levelWorld(levelIndex)?.key) || 'summer'];
const wagonPalette = (k) => WAGON_PAL[LOOK.wagons[(k - 1) % LOOK.wagons.length]];
const smokeColor = () => LOOK.smoke;

// ---------- Save data ----------
// Stars are saved per level id, so levels can be reordered without moving anyone's progress.
// { stars: { [id]: 0..3 }, coins: { [id]: best coins }, open: [ids unlocked by an old save], sound,
//   spent: always 0 now (coins spent in the old shop, given back) }
// Level order of the first save format (stars by position). Never change this list.
const LEGACY_ORDER = ['forsta-resan', 'runt-hornet', 'slalom', 'over-bron', 'fardiga-spar', 'korsningen',
  'inga-kurvor-kvar', 'sjon', 'skogen', 'snurran', 'langa-vagen', 'mastarbanan', 'tunneln', 'vaxeln', 'bergspasset',
  'korsvaxeln', 'tunnelslingan', 'expertexpressen', 'stalbron', 'smala-stallet', 'avlastning', 'lastplatsen',
  'leverans', 'tung-leverans', 'byte', 'tunnelfrakt', 'vaxelfrakt', 'godsexpressen'];

const newSave = (sound = true) => ({ stars: {}, coins: {}, open: [], sound, spent: 0, ach: {}, stats: {} });
// Saves from before the shop have stars but no coins: every level has 2 coins and stars = 1 + coins.
function coinsFromStars(stars) {
  const coins = {};
  for (const [id, st] of Object.entries(stars)) if (st > 1) coins[id] = st - 1;
  return coins;
}

function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && Array.isArray(s.stars)) {
      // Old format: stars by position. Keep every star and every level that was open.
      const m = newSave(s.sound !== false);
      s.stars.forEach((st, i) => { if (st > 0 && LEGACY_ORDER[i]) m.stars[LEGACY_ORDER[i]] = st; });
      m.open = LEGACY_ORDER.slice(0, s.unlocked || 1);
      m.coins = coinsFromStars(m.stars);
      return m;
    }
    if (s && s.stars && typeof s.stars === 'object') {
      const m = { ...newSave(), ...s };
      m.ach = m.ach || {}; m.stats = m.stats || {};
      if (!s.coins) m.coins = coinsFromStars(m.stars);
      // The old shop is gone: coins spent there are given back, bought items dropped
      m.spent = 0; delete m.owned; delete m.equipped;
      return m;
    }
  } catch (e) { /* ignore */ }
  return newSave();
}
function writeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ }
}
let save = loadSave();
// Secret test link: index.html?alla opens every level. Not saved, so the
// normal unlock order is back as soon as the page is opened without it.
const UNLOCK_ALL = TEST_MODE || new URLSearchParams(location.search).has('alla');

// Stars: 1 for reaching the goal, 2 with some coins, 3 only with every coin
// (same rule as own levels in js/editor.js; most levels have 2 coins, some more).
const levelCoins = (lv) => lv.map.join('').split('c').length - 1;
const starsForCoins = (got, total) => (got >= total ? 3 : got > 0 ? 2 : 1);
// Saves from before this rule could have 3 stars with only some coins on levels with more than 2.
for (const lv of LEVELS) {
  if (save.stars[lv.id] === 3 && (save.coins[lv.id] || 0) < levelCoins(lv)) save.stars[lv.id] = 2;
}

const starsFor = (i) => save.stars[LEVELS[i].id] || 0;
// Coins earned = best coins per level (replaying never pays twice); balance = earned - spent
const earnedCoins = () => LEVELS.reduce((n, lv) => n + (save.coins[lv.id] || 0), 0);
const balance = () => earnedCoins() - save.spent;
// A level is open when it is the first one, already finished, the one after a finished level,
// or was open in an old save.
function isUnlocked(i) {
  return UNLOCK_ALL || i === 0 || starsFor(i) > 0 || starsFor(i - 1) > 0 || save.open.includes(LEVELS[i].id);
}

// ---------- Sound (WebAudio, no files needed) ----------
const Sound = {
  ctx: null,
  noiseBuf: null,            // two seconds of white noise, shared by all noisy sounds
  init() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
    }
    if (this.ctx && !this.noiseBuf) {
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  on() { return save.sound && this.ctx && this.noiseBuf; },
  tone(freq, dur, type = 'sine', vol = 0.15, delay = 0, slideTo = null) {
    if (!this.on()) return;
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
  // Filtered noise. opts: type (lowpass/highpass/bandpass), to (filter slides to this
  // frequency), q, attack.
  noise(dur, vol = 0.2, delay = 0, freq = 1200, opts = {}) {
    if (!this.on()) return;
    const c = this.ctx, t = c.currentTime + delay;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf;
    f.type = opts.type || 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    if (opts.q) f.Q.value = opts.q;
    const a = Math.min(opts.attack || 0.004, dur / 2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t, Math.random() * Math.max(0, 1.9 - dur), dur + 0.05);
  },
  place() { this.tone(520, 0.08, 'triangle', 0.12); },
  rotate() { this.tone(700, 0.06, 'triangle', 0.08); },
  remove() { this.tone(300, 0.1, 'triangle', 0.1, 0, 180); },
  error() { this.tone(140, 0.18, 'square', 0.06); },
  coin() { this.tone(1320, 0.1, 'square', 0.06); this.tone(1760, 0.25, 'square', 0.06, 0.08); },
  // At a stop: a two-note ding, then a clank if wagons couple or uncouple
  stop(dw) {
    this.tone(880, 0.18, 'sine', 0.1); this.tone(660, 0.3, 'sine', 0.1, 0.18);
    if (dw) { this.tone(110, 0.08, 'square', 0.08, 0.55); this.tone(90, 0.1, 'square', 0.07, 0.62); }
  },
  // Steam whistle: a three-note chime that bends up into tune, with a little vibrato and the
  // breath of the steam. A short blast, then a long one.
  whistle() {
    if (!this.on()) return;
    const c = this.ctx;
    const blast = (delay, dur) => {
      const t = c.currentTime + delay;
      const out = c.createGain(), lp = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 2400;
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.07, t + 0.06);
      out.gain.setValueAtTime(0.07, t + dur - 0.1);
      out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      lp.connect(out).connect(c.destination);
      const vib = c.createOscillator(), vg = c.createGain();
      vib.frequency.value = 6; vg.gain.value = 3;
      vib.connect(vg);
      for (const f of [466, 587, 698]) {
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 0.93, t);
        o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
        vg.connect(o.frequency);
        g.gain.value = 0.3;
        o.connect(g).connect(lp);
        o.start(t); o.stop(t + dur + 0.05);
      }
      vib.start(t); vib.stop(t + dur + 0.05);
      this.noise(dur, 0.035, delay, 1600, { type: 'bandpass', q: 1.2, attack: 0.05 });
    };
    blast(0, 0.3); blast(0.4, 0.8);
  },
  // A steam chuff from the chimney
  chug() { this.noise(0.13, 0.08, 0, 900, { type: 'bandpass', to: 280, q: 0.9, attack: 0.01 }); },
  // Clickety-clack: the wheels of the front and back of the locomotive over a rail joint
  clack() {
    for (const d of [0, 0.085]) {
      this.noise(0.03, 0.08, d, 2200, { type: 'bandpass', q: 2.5 });
      this.tone(95, 0.05, 'sine', 0.07, d);
    }
  },
  hiss(dur = 0.7) { this.noise(dur, 0.05, 0, 4500, { type: 'highpass', attack: 0.03 }); },
  crash() {
    this.tone(90, 0.4, 'sine', 0.3, 0, 35);                      // heavy thump
    this.noise(0.7, 0.35, 0, 2500, { to: 400 });                  // crunch
    for (let i = 0; i < 5; i++) {                                  // metal pieces clanging
      this.tone(380 + Math.random() * 900, 0.18, 'square', 0.03, 0.03 + Math.random() * 0.35);
    }
  },
  // A train too heavy for the hill: the chuffs slow down, then a sad slide down
  stall() {
    [[0, 0.1], [0.25, 0.08], [0.55, 0.06]].forEach(([d, v]) => this.noise(0.2, v, d, 800, { type: 'bandpass', to: 220, q: 0.9, attack: 0.01 }));
    this.tone(440, 0.7, 'triangle', 0.08, 0.6, 170);
  },
  cargo(delta) { this.tone(delta > 0 ? 220 : 330, 0.12, 'square', 0.07); this.tone(delta > 0 ? 330 : 220, 0.12, 'square', 0.07, 0.1); },
  // The bridge gives way (wood cracks, steel groans), the train hits the water, bubbles rise
  // A stone bridge breaking up: a rumble and blocks knocking together
  crumble() {
    this.noise(0.9, 0.3, 0, 400, { to: 120, attack: 0.03 });
    for (let i = 0; i < 6; i++) this.tone(90 + Math.random() * 120, 0.12, 'triangle', 0.12, 0.05 + i * 0.09 + Math.random() * 0.04, 50);
  },
  // A train sinking into lava: hiss and bubbles
  sizzle() {
    this.noise(1.3, 0.3, 0, 5000, { type: 'highpass', attack: 0.02 });
    for (let i = 0; i < 7; i++) { const f = 120 + Math.random() * 160; this.tone(f, 0.1, 'sine', 0.1, 0.2 + Math.random() * 1.0, f * 0.6); }
  },
  splash(steel = false) {
    if (steel) {
      this.tone(160, 0.45, 'sawtooth', 0.05, 0, 60);
      this.tone(240, 0.35, 'square', 0.025, 0.05, 110);
    } else {
      for (let i = 0; i < 4; i++) this.noise(0.05, 0.12, i * 0.07 + Math.random() * 0.03, 2500, { type: 'highpass' });
    }
    this.tone(110, 0.35, 'sine', 0.25, 0.3, 40);
    this.noise(1.1, 0.33, 0.3, 3000, { to: 300, attack: 0.01 });
    for (let i = 0; i < 9; i++) {
      const f = 300 + Math.random() * 500;
      this.tone(f, 0.07, 'sine', 0.06, 0.7 + Math.random() * 0.9, f * 1.9);
    }
  },
  // People at the goal: clapping and a few happy "yay"s
  cheer() {
    if (!this.on()) return;
    for (let i = 0; i < 30; i++) {
      this.noise(0.035, 0.04 + Math.random() * 0.05, 0.1 + Math.random() * 1.7, 1200 + Math.random() * 1600, { type: 'bandpass', q: 1.3 });
    }
    const c = this.ctx;
    for (let i = 0; i < 5; i++) {
      const t = c.currentTime + 0.05 + Math.random() * 0.35, f = 260 + Math.random() * 240, dur = 0.55 + Math.random() * 0.3;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 1.35, t + dur * 0.35);
      o.frequency.linearRampToValueAtTime(f * 0.9, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.025, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      for (const [ff, q] of [[850, 4], [1250, 5]]) {          // vowel "a/e" formants
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = ff; bp.Q.value = q;
        g.connect(bp).connect(c.destination);
      }
      o.start(t); o.stop(t + dur + 0.05);
    }
  },
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.14, i * 0.12)); },
};

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
// A coin drawn with CSS: the coin emoji is missing from older emoji fonts (e.g. Windows 10)
const COIN = '<span class="coin-icon"></span>';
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
const ghostO = { straight: 1, curve: 0, cross: 0, woodBridge: 1, steelBridge: 1, stoneBridge: 1, signal: 1, ySwitch: 4, sideSwitch: 6 };
let hover = null;          // { x, y }
let mode = 'build';        // 'build' | 'run' | 'result'
let run = null;            // active run data
let particles = [];
let shake = 0;
let time = 0;
let errorFlash = null;     // { idx, t } cell flashing red
let portals = new Map();   // cell index -> { side, to: [x, y], outDir, color }
let switches = new Map();  // cell index -> { k, stem, a, b }
let cargoAt = new Map();   // cell index -> { ns, delta }  load (+1) / unload (-1) stations
// The red train's stops (H), in order: n = 0, 1, ... It halts at the next one, picks up `pick`
// parked wagons or leaves `drop` wagons there, and must have made every stop before the goal.
let stopAt = new Map();    // cell index -> { n, ns, pick, drop }
const PARKED_PAL = 'green'; // parked wagons waiting at a stop (they keep the colour on the train)
let gateAt = new Map();    // cell index -> { k, ns, color }  gates, closed until their lever is passed
let leverAt = new Map();   // cell index -> { k, ns, color }
const GATE_COLORS = ['#2980b9', '#d35400', '#16a085', '#8e44ad'];
let train = { wagons: 2, load: 0 };
let deliver = 0;           // crates the train must bring to the goal
// All trains of the level: [{ start, dir, goal, side, wagons, load, deliver }]. Most levels
// have one; a second (blue) train runs from 'a' to 'b' and a third (green) from 'd' to 'e'.
// All of them leave at once.
let trainDefs = [];
let nearTower = new Set();  // cells next to a water tower (a train driving onto one fills up)
// Zebra herd (`herd: { dir, len, speed }`): zebras walk round a closed trail of z cells (starting
// at Z) for ever; a train that touches one crashes. Track can be built across the trail.
let herd = null;           // { segs, cum, lap, d0, v, len } or null
const TRAIN_NAMES = ['röda', 'blå', 'gröna'];
const TRAIN_LOOKS = [
  { loco: ['#ff8a75', '#d63c2a', '#6e1a12', '#7b241c'], wagon: 'red', roof: ['#f08a7a', '#c0392b', '#8e2a1f'], arrow: '#e74c3c' },
  { loco: ['#9fd3ff', '#2e86de', '#123e6e', '#1b4f72'], wagon: 'blue', roof: ['#8cc7ee', '#2e86c1', '#1b4f72'], arrow: '#2e86de' },
  { loco: ['#a9eea0', '#27ae60', '#0f4d2a', '#1d6b3c'], wagon: 'green', roof: ['#9fe0a8', '#27ae60', '#1d6b3c'], arrow: '#27ae60' },
];
const multi = () => trainDefs.length > 1;
// "röda tåget", "blå snabbtåget", ...
const trainName = (i) => `${TRAIN_NAMES[i]} ${trainDefs[i] && trainDefs[i].speed > 1 ? 'snabbtåget' : 'tåget'}`;
let showWeight = false;    // weight, bridge signs and weight badge only where weight matters
let badgePulse = -10;      // time the weight badge last changed (for a little pop)
let badgePoses = [];       // where to draw each train's weight badge this frame
const TUNNEL_COLORS = ['#8e44ad', '#e67e22', '#16a085', '#c0392b'];

// ---------- Level loading ----------
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

// Player-made levels (js/editor.js): null for the built-in levels, otherwise
// { kind: 'edit' | 'test' | 'play', ... }. They never touch stars or coins in `save`.
let custom = null;

function loadLevel(i) {
  custom = null;
  levelIndex = i;
  attempt = { t0: performance.now(), runs: 0, removed: false };
  openLevel(LEVELS[i], `${TEST_MODE ? 'Test' : 'Bana'} ${i + 1}: ${LEVELS[i].name}`, LEVELS[i].tip);
}

// Show a level definition on the board, ready to build on
function openLevel(def, title, tip) {
  parseLevel(def, custom ? 0 : levelIndex);
  selected = PIECE_TYPES.find((t) => invCount(t) > 0) || 'straight';
  mode = 'build';
  run = null;
  particles = [];
  resize();
  $('levelTitle').textContent = title;
  $('tip').textContent = '💡 ' + tip;
  $('tip').classList.toggle('hidden', !tip);
  buildPieceButtons();
  updateUI();
  showScreen('game');
}

// Read a level definition into the board state (cells, tunnels, switches, train, ...).
// The editor calls this after every change to redraw its draft.
function parseLevel(def, seedBase = 0) {
  L = def;
  const i = seedBase;
  rows = L.map.length; cols = L.map[0].length;
  cells = [];
  startCell = null; goalCell = null;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const ch = L.map[y][x];
      const c = { x, y, terrain: 'grass', coin: false, fixed: null, station: null, seed: hash(y * 31 + x + i * 7),
        high: !!(L.high && L.high[y] && L.high[y][x] === '^') };
      if (ch === '#') c.terrain = 'rock';
      else if (ch === 'T') c.terrain = 'tree';
      else if (ch === 'V') c.terrain = 'tower';
      else if (ch === '~') c.terrain = 'water';
      else if (ch === 'c') c.coin = true;
      else if (ch === 'z' || ch === 'Z') { c.trail = true; c.herdStart = ch === 'Z'; }
      // swap (train2.swap): only A and B; the blue train starts at B and goes to A, so each
      // station is one train's start and the other train's goal (goalFor)
      else if (ch === 'A') { c.station = 'start'; c.trainNo = 0; startCell = c; if (L.train2 && L.train2.swap) c.goalFor = 1; }
      else if (ch === 'B' && L.train2 && L.train2.swap) { c.station = 'start'; c.trainNo = 1; c.goalFor = 0; goalCell = c; }
      else if (ch === 'B') { c.station = 'goal'; c.trainNo = 0; goalCell = c; }
      else if (ch === 'a') { c.station = 'start'; c.trainNo = 1; }
      else if (ch === 'b') { c.station = 'goal'; c.trainNo = 1; }
      else if (ch === 'd') { c.station = 'start'; c.trainNo = 2; }
      else if (ch === 'e') { c.station = 'goal'; c.trainNo = 2; }
      else if (ch === 'O') c.portal = true;
      else if (ch === 'Y') c.sw = true;
      else if (ch === 'L') c.cargo = true;
      else if (ch === 'H') c.stop = true;
      else if (ch === 'G') c.gate = true;
      else if (ch === 'K') c.lever = true;
      else if (ch === 'R') { c.ramp = true; c.high = false; }
      else if (FIXED[ch]) c.fixed = { ...FIXED[ch] };
      cells.push(c);
    }
  }
  portals = new Map();
  (L.tunnels || []).forEach(([[ax, ay, as], end2], k) => {
    if (!end2) { // a half-built tunnel in the editor: drawn, never driven through
      portals.set(ay * cols + ax, { side: DIR[as], to: null, outDir: DIR[as], color: TUNNEL_COLORS[k % 4] });
      return;
    }
    const [bx, by, bs] = end2;
    portals.set(ay * cols + ax, { side: DIR[as], to: [bx, by], outDir: DIR[bs], color: TUNNEL_COLORS[k % 4] });
    portals.set(by * cols + bx, { side: DIR[bs], to: [ax, ay], outDir: DIR[as], color: TUNNEL_COLORS[k % 4] });
  });
  switches = new Map();
  gateAt = new Map(); leverAt = new Map();
  const nGates = (L.gates || []).length;
  (L.switches || []).forEach((sw, k) => {
    // A switch with a lever keeps its way until a train passes the lever, which flips it
    const color = sw.lever ? GATE_COLORS[(nGates + k) % GATE_COLORS.length] : null;
    switches.set(sw.at[1] * cols + sw.at[0], { k, stem: DIR[sw.stem], a: DIR[sw.a], b: DIR[sw.b], merge: !!sw.merge, lever: !!sw.lever, color });
    if (sw.lever) leverAt.set(sw.lever[1] * cols + sw.lever[0], { sk: k, ns: sw.leverAxis === 'NS', color });
  });
  cargoAt = new Map();
  (L.cargo || []).forEach((cg) => {
    cargoAt.set(cg.at[1] * cols + cg.at[0], { ns: cg.axis === 'NS', delta: cg.kind === 'load' ? 1 : -1 });
  });
  stopAt = new Map();
  (L.stops || []).forEach((st, n) => {
    stopAt.set(st.at[1] * cols + st.at[0], { n, ns: st.axis === 'NS', pick: st.pick || 0, drop: st.drop || 0 });
  });
  (L.gates || []).forEach((g, k) => { // in the editor a gate can be waiting for its lever
    const color = GATE_COLORS[k % GATE_COLORS.length];
    gateAt.set(g.at[1] * cols + g.at[0], { k, ns: g.axis === 'NS', color });
    if (g.lever) leverAt.set(g.lever[1] * cols + g.lever[0], { k, ns: g.leverAxis === 'NS', color });
  });
  (L.ramps || []).forEach((r) => { // in the editor a ramp may point the wrong way: drawn, still a ramp
    const c = cells[r.at[1] * cols + r.at[0]];
    if (c && c.ramp) c.rampUp = DIR[r.up];
  });
  train = { wagons: 2, load: 0, ...(L.train || {}) };
  deliver = L.deliver || 0;
  startDir = DIR[L.start];
  goalSide = DIR[L.goal];
  trainDefs = [];
  // delay: n = the train leaves its station n time units after Kör
  if (startCell) trainDefs.push({ start: startCell, dir: startDir, goal: goalCell, side: goalSide, ...train, deliver, speed: train.fast ? FAST : 1, delay: train.delay || 0 });
  [L.train2, L.train3].forEach((def, k) => {
    if (!def) return;
    const t2 = { wagons: 2, load: 0, deliver: 0, ...def };
    if (k === 0 && t2.swap) { // leaves B the way the red train comes in, arrives at A the way red leaves
      trainDefs.push({ start: goalCell, goal: startCell, dir: goalSide, side: startDir, wagons: t2.wagons, load: t2.load, deliver: t2.deliver, speed: t2.fast ? FAST : 1, delay: t2.delay || 0, water: t2.water || 0 });
      return;
    }
    trainDefs.push({ start: cells.find((c) => c.station === 'start' && c.trainNo === k + 1),
      goal: cells.find((c) => c.station === 'goal' && c.trainNo === k + 1),
      dir: DIR[t2.start], side: DIR[t2.goal], wagons: t2.wagons, load: t2.load, deliver: t2.deliver, speed: t2.fast ? FAST : 1, delay: t2.delay || 0, water: t2.water || 0 });
  });
  herd = buildHerd();
  nearTower = new Set();
  for (const c of cells) if (c.terrain === 'tower') for (let d = 0; d < 4; d++) {
    const n = cellAt(c.x + DX[d], c.y + DY[d]);
    if (n) nearTower.add(n.y * cols + n.x);
  }
  // Weight matters when there are bridges or ramps and either the load can change or a
  // train is too heavy for one of them.
  const limits = Object.keys(BRIDGE_MAX).filter((t) => (L.inv[t] || 0) > 0).map((t) => BRIDGE_MAX[t]);
  if (cells.some((c) => c.ramp)) limits.push(CLIMB_MAX);
  showWeight = limits.length > 0 &&
    (cargoAt.size > 0 || [...stopAt.values()].some((st) => st.pick || st.drop) ||
      trainDefs.some((td) => limits.some((m) => m < 1 + td.wagons + td.load)));
  invalidateGraphics(); // bridge and ramp signs depend on showWeight
  placed = new Map();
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
  invalidateGraphics();
  $('tip').style.width = cols * CS + 'px';
}

const cellAt = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows) ? null : cells[y * cols + x];
const pieceAt = (c) => c.fixed || placed.get(c.y * cols + c.x) || null;

function usedCount(type) {
  let n = 0;
  for (const p of placed.values()) if (p.type === type) n++;
  return n;
}
const invCount = (type) => L.inv[type] || 0;
const leftCount = (type) => invCount(type) - usedCount(type);

function canBuildOn(c) {
  return c && !c.fixed && !c.station && !c.portal && !c.sw && !c.cargo && !c.stop && !c.gate && !c.lever && !c.ramp && (c.terrain === 'grass' || c.terrain === 'water');
}
// Bridges only on water, and only bridges on water
const fitsTerrain = (type, c) => isBridge(type) === (c.terrain === 'water');
// Height of a cell at one of its edges: 1 on high ground, 0 on low ground. A ramp is low at
// its foot and high at its top. The train can only cross an edge where both sides match.
const edgeHeight = (c, side) => (c.ramp ? (side === c.rampUp ? 1 : 0) : (c.high ? 1 : 0));

// Load of train i right now: changes during a run when it passes load stations
function currentLoad(i = 0) {
  const td = trainDefs[i];
  if (!td) return train.load;
  let l = td.load;
  if (run && run.trains) for (const ev of run.trains[i].loadEvents) if (run.t >= ev.t) l = ev.load;
  return l;
}
// Wagons of train i right now: change during a run when it couples or leaves wagons at stops
function currentWagons(i = 0) {
  const td = trainDefs[i];
  if (!td) return train.wagons;
  return run && run.trains ? wagonsAt(run.trains[i], run.t) : td.wagons;
}
const trainWeight = (i = 0) => 1 + currentWagons(i) + currentLoad(i);

// ---------- UI ----------
function showScreen(which) {
  $('gameScreen').classList.toggle('hidden', which !== 'game');
  $('levelScreen').classList.toggle('hidden', which !== 'levels');
  $('mineScreen').classList.toggle('hidden', which !== 'mine');
  $('achScreen').classList.toggle('hidden', which !== 'ach');
  if (which === 'ach') { buildAchievements(); $('levelTitle').textContent = ''; }
  if (which !== 'game') { custom = null; if (mode === 'edit') mode = 'build'; document.body.dataset.world = ''; }
  // The editor has its own panel in place of the piece panel
  $('panel').classList.toggle('hidden', mode === 'edit');
  $('editPanel').classList.toggle('hidden', mode !== 'edit');
  if (which === 'levels') { buildLevelGrid(); $('levelTitle').textContent = TEST_MODE ? 'Testbanor' : ''; }
  if (which === 'mine') { buildMyLevels(); $('levelTitle').textContent = ''; }
}

function buildPieceButtons() {
  const box = $('pieces');
  box.innerHTML = '';
  PIECE_TYPES.forEach((t, k) => {
    if (invCount(t) <= 0) return;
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
    b.querySelector('.count').textContent = custom && custom.kind === 'test' ? '∞' : '× ' + left;
    const c2 = b.querySelector('canvas').getContext('2d');
    c2.clearRect(0, 0, 96, 96);
    drawPieceIcon(c2, t, ghostO[t]);
  }
  const running = mode !== 'build';
  const btn = $('btnRun');
  btn.textContent = running ? '■ Stoppa' : '▶ Kör!';
  btn.className = 'big ' + (running ? 'stop' : 'go');
  $('btnClear').disabled = running;
  $('btnBackToEdit').classList.toggle('hidden', !(custom && custom.kind === 'test'));
  $('helpSwitch').classList.toggle('hidden', !(invCount('ySwitch') || invCount('sideSwitch')));
  $('btnBackToEdit').disabled = running;
  const total = cells.filter((c) => c.coin).length;
  const got = run ? run.coinsTaken.size : 0;
  $('coinInfo').innerHTML = `${COIN} Mynt: ${got} / ${total}`;
  // Weight and delivery info only where they matter
  const ti = $('trainInfo');
  const anyDeliver = trainDefs.some((td) => td.deliver);
  ti.classList.toggle('hidden', !showWeight && !anyDeliver);
  ti.innerHTML = trainDefs.map((td, i) => {
    const name = multi() ? `${trainName(i)[0].toUpperCase() + trainName(i).slice(1)}s` : 'Tågets';
    const goal = multi() ? 'sitt mål' : 'målet';
    return (showWeight ? `⚖️ ${name} vikt: <b>${trainWeight(i)}</b><small>lok 1 + ${currentWagons(i)} vagnar + ${currentLoad(i)} last</small>` : '') +
      (td.deliver ? `<small class="deliver">📦 Leverera ${td.deliver} ${td.deliver === 1 ? 'låda' : 'lådor'} till ${goal} (${currentLoad(i)} på tåget)</small>` : '');
  }).join('');
}

// Worlds: each group of levels has its own setting (only the drawing changes, never the rules).
// A world starts at the level with this id (by id, so inserting levels never moves a boundary)
// and lasts until the next world starts. Levels before the first one are in Sommarängen.
const WORLDS = [
  { key: 'autumn', name: 'Höstskogen', start: 'tunneln' },
  { key: 'savanna', name: 'Savannen', start: 'stalbron' },
  { key: 'winter', name: 'Vinterfjället', start: 'uppfor-backen' },
  { key: 'desert', name: 'Öknen', start: 'vattentornet' },
  { key: 'moon', name: 'Månen', start: 'klippvagen' },
  { key: 'city', name: 'Storstaden', start: 'rundturen' },
  { key: 'lava', name: 'Vulkanen', start: 'askdalen' },
];
function levelWorld(i) {
  const lv = LEVELS[i];
  if (lv && lv.world) return WORLDS.find((wd) => wd.key === lv.world) || null; // test levels name their world
  let w = null;
  for (const wd of WORLDS) {
    const s = LEVELS.findIndex((l) => l.id === wd.start);
    if (s >= 0 && i >= s) w = wd;
  }
  return w;
}

// ---------- Achievements ----------
// Saved in save.ach (key -> true) and save.stats (counters). Time and "on sight" are tracked
// only while a level is open (attempt). Own levels count for the crash ones, not for the rest.
const FAST_PIECES = 15, FAST_SECONDS = 120;   // Blixtsnabb: a level with at least 15 pieces in 2 minutes
const ONSIGHT_PIECES = 10;                    // Rakt på: a level with at least 10 pieces
const CRASH_GOAL = 100;
let attempt = null; // { t0, runs, removed } for the level on screen
function achievementList() {
  // (only worlds that have levels: one can be added for test levels before its first level is in the game)
  const worlds = [{ key: 'summer', name: 'Sommarängen' }, ...WORLDS.filter((w) => LEVELS.some((l) => l.id === w.start))];
  const icons = { summer: '🌻', autumn: '🍂', savanna: '🦒', winter: '⛄', desert: '🌵', moon: '🌙', city: '🏙️', lava: '🌋' };
  return [
    { key: 'first', icon: '🚂', name: 'Första resan', text: 'Klara din första bana.' },
    ...worlds.map((w) => ({ key: 'world-' + w.key, icon: icons[w.key] || '🏅', name: w.name, text: `Klara alla banor i ${w.name}.`, world: w.key })),
    { key: 'all', icon: '🏆', name: 'Tågmästaren', text: 'Klara alla banor i spelet.' },
    { key: 'fast', icon: '⚡', name: 'Blixtsnabb', text: `Klara en bana med minst ${FAST_PIECES} bitar på under ${FAST_SECONDS / 60} minuter.` },
    { key: 'onsight', icon: '🎯', name: 'Rakt på', text: `Klara en bana med minst ${ONSIGHT_PIECES} bitar med alla mynt på första försöket, utan att ta bort en enda bit.` },
    { key: 'crash100', icon: '💥', name: 'Krockkungen', text: `Krascha ${CRASH_GOAL} gånger.`, count: () => save.stats.crashes || 0, goal: CRASH_GOAL },
    { key: 'bridge', icon: '🌊', name: 'Plask!', text: 'Kör ett för tungt tåg ut på en bro.' },
    { key: 'catchup', icon: '🚄', name: 'Upphunnen', text: 'Låt ett snabbtåg köra ikapp ett långsammare tåg och krocka.' },
  ];
}
const worldOf = (i) => (levelWorld(i) || { key: 'summer' }).key;
const worldDone = (key) => LEVELS.every((lv, i) => worldOf(i) !== key || starsFor(i) > 0);
// Gives an achievement (once). Not in the test environment's levels.
function award(key, silent = false) {
  if (save.ach[key]) return;
  save.ach[key] = true;
  writeSave();
  if (!silent) showToast(achievementList().find((a) => a.key === key));
}
// Achievements that follow from the stars (also for saves from before achievements)
function checkProgress(silent = false) {
  if (TEST_MODE) return;
  if (LEVELS.some((lv, i) => starsFor(i) > 0)) award('first', silent);
  for (const a of achievementList()) if (a.world && worldDone(a.world)) award(a.key, silent);
  if (LEVELS.every((lv, i) => starsFor(i) > 0)) award('all', silent);
}
let toastTimer = null;
const toastQueue = [];
function showToast(a) {
  if (!a) return;
  toastQueue.push(a);
  if (toastQueue.length === 1) nextToast();
}
function nextToast() {
  const a = toastQueue[0];
  if (!a) return;
  const t = $('toast');
  t.innerHTML = `<span class="ach-icon">${a.icon}</span><div><small>Ny utmärkelse!</small><b>${a.name}</b></div>`;
  t.classList.remove('hidden');
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  Sound.coin();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.add('hidden'); toastQueue.shift(); setTimeout(nextToast, 250); }, 3200);
}
// Called when a run ends (official and own levels)
function runAchievements(r) {
  if (TEST_MODE) return;
  if (r.result === 'crash' && !r.soft) {
    save.stats.crashes = (save.stats.crashes || 0) + 1;
    writeSave();
    if (save.stats.crashes >= CRASH_GOAL) award('crash100');
  }
  if (r.reason === 'bridge') award('bridge');
  if (r.reason === 'collide' && caughtUp(r)) award('catchup');
  if (custom || !attempt) return;
  attempt.runs++;
  if (r.result !== 'win') return;
  checkProgress();
  const pieces = Object.values(L.inv).reduce((n, k) => n + k, 0);
  const secs = (performance.now() - attempt.t0) / 1000;
  if (pieces >= FAST_PIECES && secs < FAST_SECONDS) award('fast');
  if (pieces >= ONSIGHT_PIECES && attempt.runs === 1 && !attempt.removed && r.coinsTaken.size >= levelCoins(L)) award('onsight');
}
// A rear-end crash: an express's locomotive runs into a slower train going the same way
function caughtUp(r) {
  const t = r.tEnd, P = r.trains;
  for (let f = 0; f < P.length; f++) for (let s = 0; s < P.length; s++) {
    if (f === s || trainDefs[f].speed <= trainDefs[s].speed) continue;
    const df = distAt(P[f], t), loco = posAt(P[f], df), back = posAt(P[f], df - 0.15);
    const hx = loco.x - back.x, hy = loco.y - back.y;
    const ds = distAt(P[s], t);
    for (let k = 0; k <= P[s].wagons; k++) {
      const car = posAt(P[s], ds - CAR_GAP * k), behind = posAt(P[s], ds - CAR_GAP * k - 0.15);
      if (Math.hypot(car.x - loco.x, car.y - loco.y) > COLLIDE_DIST * 1.1) continue;
      const sx = car.x - behind.x, sy = car.y - behind.y;
      const dot = (hx * sx + hy * sy) / ((Math.hypot(hx, hy) * Math.hypot(sx, sy)) || 1);
      if (dot > 0.5) return true;
    }
  }
  return false;
}
function buildAchievements() {
  const list = achievementList();
  const got = list.filter((a) => save.ach[a.key]).length;
  $('achCount').textContent = `${got} / ${list.length}`;
  const box = $('achList');
  box.innerHTML = '';
  for (const a of list) {
    const d = document.createElement('div');
    d.className = 'ach-card ' + (save.ach[a.key] ? 'got' : 'locked');
    const prog = a.goal && !save.ach[a.key] ? `<div class="ach-progress">${Math.min(a.count(), a.goal)} / ${a.goal}</div>` : '';
    d.innerHTML = `<div class="ach-icon">${a.icon}</div><div><div class="ach-name">${a.name}</div><div class="ach-text">${a.text}</div>${prog}</div>`;
    box.appendChild(d);
  }
}

function buildLevelGrid() {
  $('wallet').innerHTML = `${COIN} ${balance()} mynt`;
  const grid = $('levelGrid');
  grid.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const b = document.createElement('button');
    const locked = !isUnlocked(i);
    const world = levelWorld(i);
    b.className = 'level-btn' + (locked ? ' locked' : '') + (world ? ' ' + world.key : '');
    const st = starsFor(i);
    b.innerHTML = `<span class="num">${locked ? '🔒' : i + 1}</span>${lv.name}` +
      (world ? `<span class="tag">${world.name}</span>` : '') +
      `<span class="stars">${locked ? '' : '⭐'.repeat(st) + '☆'.repeat(3 - st)}</span>`;
    b.disabled = locked;
    b.addEventListener('click', () => { Sound.init(); loadLevel(i); });
    grid.appendChild(b);
  });
}

// field: optional read-only text (e.g. a link to copy); extraCoin: a coin before the extra line
function showOverlay({ icon, title, stars = null, text, extra = '', extraCoin = false, field = null, buttons }) {
  $('ovIcon').textContent = icon;
  $('ovTitle').textContent = title;
  $('ovText').textContent = text;
  $('ovExtra').textContent = extra;
  if (extraCoin && extra) $('ovExtra').insertAdjacentHTML('afterbegin', COIN + ' ');
  $('ovField').classList.toggle('hidden', field === null);
  $('ovField').value = field || '';
  $('ovStars').innerHTML = stars === null ? '' :
    [0, 1, 2].map((k) => `<span class="${k < stars ? '' : 'off'}">⭐</span>`).join('');
  const bb = $('ovButtons');
  bb.innerHTML = '';
  for (const btn of buttons) {
    const b = document.createElement('button');
    b.textContent = btn.label;
    if (btn.alt) b.className = 'alt';
    b.addEventListener('click', () => { if (!btn.keepOpen) hideOverlay(); btn.onClick(); });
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

// Rotating a switch turns its shape and keeps which branch is first (the arrow)
const rotStep = (t) => (isSwitchPiece(t) ? 2 : 1);
function rotateGhost() {
  ghostO[selected] = (ghostO[selected] + rotStep(selected)) % ORIENTS[selected];
  Sound.rotate();
  updateUI();
}

// Place a piece on an empty cell, or rotate the piece already there.
function tapCell(c) {
  if (mode !== 'build' || !c) return;
  const idx = c.y * cols + c.x;
  const p = placed.get(idx);
  if (p) {
    // A placed switch: tapping it turns its arrow to the other branch (rotate it with R or the wheel)
    if (isSwitchPiece(p.type)) { p.o ^= 1; ghostO[p.type] = p.o; Sound.rotate(); updateUI(); }
    else if (ORIENTS[p.type] > 1) { p.o = (p.o + 1) % ORIENTS[p.type]; ghostO[p.type] = p.o; Sound.rotate(); updateUI(); }
    return;
  }
  if (!canBuildOn(c)) return flashError(c);
  if (!fitsTerrain(selected, c)) return flashError(c);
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
  if (attempt) attempt.removed = true;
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
  if (mode === 'edit') {
    if (ev.pointerType !== 'mouse' || ev.button === 0) editorPointerDown(c, ev);
    return;
  }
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
  if (mode === 'edit') {
    hover = ev.pointerType === 'mouse' && c ? { x: c.x, y: c.y } : null;
    editorPointerMove(c, ev);
    return;
  }
  if (ev.pointerType === 'mouse') { hover = c ? { x: c.x, y: c.y } : null; return; }
  // Sliding the finger to another cell cancels the tap / long press.
  if (press && press.id === ev.pointerId && c !== press.c) cancelPress();
});

canvas.addEventListener('pointerup', (ev) => {
  if (mode === 'edit') { editorPointerUp(ev); return; }
  if (ev.pointerType === 'mouse' || !press || press.id !== ev.pointerId) return;
  Sound.init(); // iOS only unlocks audio on touch end
  const { c, long } = press;
  cancelPress();
  if (!long) tapCell(c);
});
canvas.addEventListener('pointercancel', (ev) => { cancelPress(); if (mode === 'edit') editorPointerUp(ev); });
canvas.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') hover = null; });

canvas.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (lastPointer !== 'mouse') return; // touch long press is handled above
  if (mode === 'edit') editorErase(cellFromEvent(ev));
  else removeAt(cellFromEvent(ev));
});

canvas.addEventListener('wheel', (ev) => {
  if (mode !== 'build') return;
  ev.preventDefault();
  const c = cellFromEvent(ev);
  const p = c && placed.get(c.y * cols + c.x);
  if (p && ORIENTS[p.type] > 1) {
    const step = ev.deltaY > 0 ? rotStep(p.type) : ORIENTS[p.type] - rotStep(p.type);
    p.o = (p.o + step) % ORIENTS[p.type];
    Sound.rotate();
  } else {
    rotateGhost();
  }
}, { passive: false });

window.addEventListener('keydown', (ev) => {
  if (!L || !$('overlay').classList.contains('hidden') || $('gameScreen').classList.contains('hidden')) return;
  if (mode === 'edit' || /^(INPUT|TEXTAREA)$/.test(ev.target.tagName)) return;
  if (ev.key === 'r' || ev.key === 'R') { if (mode === 'build') rotateGhost(); }
  else if (/^[1-8]$/.test(ev.key)) {
    const t = PIECE_TYPES[+ev.key - 1];
    if (invCount(t) > 0) { selected = t; updateUI(); }
  } else if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggleRun(); }
});

window.addEventListener('resize', resize);

$('btnRun').addEventListener('click', () => { Sound.init(); toggleRun(); });
$('btnClear').addEventListener('click', () => { if (mode === 'build') { if (attempt && placed.size) attempt.removed = true; placed.clear(); Sound.remove(); updateUI(); } });
$('btnLevels').addEventListener('click', () => {
  // From the editor or a test run: js/editor.js asks first if there are unsaved changes
  if (custom && (custom.kind === 'edit' || custom.kind === 'test')) { leaveEditor(); return; }
  const mine = custom && !$('gameScreen').classList.contains('hidden'); // from an own level, back to "Mina banor"
  stopRun(); hideOverlay(); showScreen(mine ? 'mine' : 'levels');
});
$('btnSound').addEventListener('click', () => {
  save.sound = !save.sound; writeSave();
  $('btnSound').textContent = save.sound ? '🔊' : '🔇';
});
$('btnAch').addEventListener('click', () => { Sound.init(); showScreen('ach'); });
$('btnAchBack').addEventListener('click', () => showScreen('levels'));
checkProgress(true); // saves from before achievements get what they have already earned

$('btnReset').addEventListener('click', () => {
  showOverlay({
    icon: '⚠️', title: 'Börja om?', text: 'Alla stjärnor, mynt och upplåsta banor försvinner.',
    buttons: [
      { label: 'Nej', alt: true, onClick: () => {} },
      { label: 'Ja, börja om', onClick: () => { save = newSave(save.sound); writeSave(); invalidateGraphics(); buildLevelGrid(); } },
    ],
  });
});

// ---------- Simulation ----------
// Builds the whole run before it is animated. Each train moves on one piece of track at a time,
// always the train that is furthest behind in time, so the trains meet switches, levers and
// gates (which they share) in the right order. Time is counted in cells: 1 = the time a train
// needs for one cell at normal speed. At the end the trains are checked for collisions.
const PACE_UP = 0.6, PACE_DOWN = 1.5;
const STALL_T = 2 * 0.4 / PACE_UP;   // a train too heavy for a ramp slows to a stop in this time
const FAST = 2;                      // an express (`fast: true`) drives twice as fast
const WAIT_T = 2;                    // how long a train waits at a signal (any train)
const COLLIDE_DIST = 0.55;           // cars of two trains closer than this (centre to centre) crash
const COLLIDE_STEP = 0.04;           // the collision check looks at the trains this often
// s.v = the train's own speed (set on every segment of an express)
const segPace = (s) => (s.slope > 0 ? PACE_UP : s.slope < 0 ? PACE_DOWN : 1) * (s.v || 1);
const segTime = (s) => (s.kind === 'stall' ? STALL_T : s.kind === 'wait' ? WAIT_T : segLength(s) / segPace(s));

// Train tr moves on into the next cell. Adds the segments it drives and returns null (moving
// on), 'arrived' (at its goal) or how the run failed.
function stepTrain(tr, sh) {
  const { x, y, dir, td } = tr;
  const push = (s) => { if (td.speed !== 1) s.v = td.speed; tr.times.push(tr.t); tr.segs.push(s); tr.t += segTime(s); };
  const weight = () => 1 + tr.wagons + tr.load;
  const nx = x + DX[dir], ny = y + DY[dir], entry = opp(dir);
  const c = cellAt(nx, ny);
  const fail = (reason) => ({ result: 'crash', reason, at: edgePoint(x, y, dir) });
  const move = (s, ex) => { push(s); tr.x = nx; tr.y = ny; tr.dir = ex; return null; };
  if (!c) return fail('offmap');
  if (td.water) {
    // Every cell the train drives onto uses one unit of water; next to a tower it fills up
    if (tr.water <= 0) return { result: 'crash', reason: 'water', soft: true, at: edgePoint(x, y, dir), water: td.water };
    tr.water = nearTower.has(ny * cols + nx) ? td.water : tr.water - 1;
    tr.wlog.push({ t: tr.t, w: tr.water, fill: nearTower.has(ny * cols + nx), x: nx, y: ny });
  }
  const hFrom = edgeHeight(cellAt(x, y), dir), hTo = edgeHeight(c, entry);
  if (hFrom !== hTo) return fail(hFrom > hTo ? 'cliffDown' : 'cliffUp');
  const goalHere = c.station === 'goal' ? c.trainNo : c.goalFor;
  if (c.station && goalHere !== tr.i && goalHere !== undefined) return fail('wrongstation');
  if (c.station && goalHere === tr.i) {
    if (entry !== td.side) return fail('wrongside');
    push({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'goal' });
    if (tr.i === 0 && tr.next < stopAt.size) return { result: 'crash', reason: 'stops', soft: true, at: { x: nx + 0.5, y: ny + 0.5 }, stop: tr.next + 1 };
    if (tr.load < td.deliver) return { result: 'crash', reason: 'delivery', soft: true, at: { x: nx + 0.5, y: ny + 0.5 }, load: tr.load, deliver: td.deliver };
    return 'arrived';
  }
  if (c.station === 'start') return fail('nopiece');
  const idx = ny * cols + nx;
  if (c.portal) {
    const pt = portals.get(idx);
    if (entry !== pt.side) return fail('tunnelside');
    const [tx, ty] = pt.to;
    push({ x: nx, y: ny, from: entry, kind: 'tunnelIn' });
    push({ x: tx, y: ty, kind: 'tunnel' });
    push({ x: tx, y: ty, to: pt.outDir, kind: 'tunnelOut' });
    tr.x = tx; tr.y = ty; tr.dir = pt.outDir;
    return null;
  }
  if (c.sw) {
    const sw = switches.get(idx);
    let ex;
    if (entry === sw.stem) { ex = sh.sw[sw.k] ? sw.b : sw.a; if (!sw.lever) sh.sw[sw.k] ^= 1; }
    else if (entry === sw.a || entry === sw.b) ex = sw.stem;
    else return fail('mismatch');
    return move({ x: nx, y: ny, from: entry, to: ex, kind: 'normal', toggle: entry === sw.stem && !sw.lever ? sw.k : -1 }, ex);
  }
  if (c.gate) {
    const g = gateAt.get(idx);
    if ((entry % 2 === 0) !== g.ns) return fail('mismatch');
    if (!(sh.open & (1 << g.k))) return fail('gate');
    return move({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'normal' }, opp(entry));
  }
  if (c.lever) {
    const g = leverAt.get(idx);
    if ((entry % 2 === 0) !== g.ns) return fail('mismatch');
    if (g.sk !== undefined) { // a switch lever: flips its switch every time
      sh.sw[g.sk] ^= 1;
      return move({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'normal', toggle: g.sk }, opp(entry));
    }
    const first = !(sh.open & (1 << g.k));
    sh.open |= 1 << g.k;
    return move({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'normal', lever: first ? g.k : -1 }, opp(entry));
  }
  if (c.cargo) {
    const cg = cargoAt.get(idx);
    if ((entry % 2 === 0) !== cg.ns) return fail('mismatch');
    const before = tr.load;
    tr.load = Math.max(0, Math.min(tr.wagons, tr.load + cg.delta));
    return move({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'normal', cargo: { delta: cg.delta, load: tr.load, changed: tr.load !== before } }, opp(entry));
  }
  if (c.stop) {
    const st = stopAt.get(idx);
    if ((entry % 2 === 0) !== st.ns) return fail('mismatch');
    // Only the red train stops, and only at its next stop; otherwise it drives straight through
    if (tr.i !== 0 || st.n !== tr.next) return move({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'normal' }, opp(entry));
    tr.next++;
    const before = tr.wagons, loadBefore = tr.load;
    tr.wagons = Math.max(0, tr.wagons + st.pick - st.drop);
    tr.load = Math.min(tr.load, tr.wagons); // crates on a wagon left behind stay with it
    push({ x: nx, y: ny, from: entry, kind: 'sigIn' });
    push({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'wait', stopEv: { n: st.n, idx, before, wagons: tr.wagons, loadBefore, load: tr.load } });
    return move({ x: nx, y: ny, to: opp(entry), kind: 'sigOut' }, opp(entry));
  }
  if (c.ramp) {
    if (entry % 2 !== c.rampUp % 2) return fail('mismatch');
    const climbing = entry === opp(c.rampUp);
    if (climbing && weight() > CLIMB_MAX) {
      // Too heavy: the train slows down halfway up, stops and rolls back
      push({ x: nx, y: ny, from: entry, kind: 'stall' });
      return { result: 'crash', reason: 'hill', soft: true, at: { x: nx + 0.5, y: ny + 0.5 }, hill: { weight: weight(), max: CLIMB_MAX } };
    }
    return move({ x: nx, y: ny, from: entry, to: opp(entry), kind: 'normal', slope: climbing ? 1 : -1 }, opp(entry));
  }
  const p = pieceAt(c);
  if (!p) return fail(c.terrain === 'rock' || c.terrain === 'tree' || c.terrain === 'tower' ? 'obstacle' : 'nopiece');
  if (isSwitchPiece(p.type)) {
    // Like a fixed switch; its state is kept per cell ('p' + index, also in the run's toggles)
    const sw = pieceSwitch(p), k = 'p' + idx;
    let ex;
    if (entry === sw.stem) { ex = sh.psw[k] ? sw.b : sw.a; sh.psw[k] = sh.psw[k] ? 0 : 1; }
    else if (entry === sw.a || entry === sw.b) ex = sw.stem;
    else return fail('mismatch');
    return move({ x: nx, y: ny, from: entry, to: ex, kind: 'normal', toggle: entry === sw.stem ? k : -1 }, ex);
  }
  const ex = exitFor(p, entry);
  if (ex < 0) return fail('mismatch');
  if (isBridge(p.type) && weight() > BRIDGE_MAX[p.type]) {
    // Too heavy: the train rolls onto the bridge and it collapses
    push({ x: nx, y: ny, from: entry, kind: 'collapse' });
    return { result: 'crash', reason: 'bridge', at: { x: nx + 0.5, y: ny + 0.5 }, bridge: { idx, weight: weight(), max: BRIDGE_MAX[p.type] } };
  }
  if (p.type === 'stoneBridge') {
    if (sh.stone.has(idx)) {
      // Crumbled behind an earlier train: this one drives off the edge
      push({ x: nx, y: ny, from: entry, kind: 'collapse' });
      return { result: 'crash', reason: 'crumbled', at: { x: nx + 0.5, y: ny + 0.5 }, crumbled: { idx } };
    }
    sh.stone.add(idx);
    return move({ x: nx, y: ny, from: entry, to: ex, kind: 'normal', stone: idx }, ex);
  }
  if (p.type === 'signal') {
    // In to the middle, wait there, then on out
    push({ x: nx, y: ny, from: entry, kind: 'sigIn' });
    push({ x: nx, y: ny, from: entry, to: ex, kind: 'wait' });
    return move({ x: nx, y: ny, to: ex, kind: 'sigOut' }, ex);
  }
  return move({ x: nx, y: ny, from: entry, to: ex, kind: 'normal' }, ex);
}

function simulate() {
  const sh = { sw: (L.switches || []).map(() => 0), psw: {}, open: 0, stone: new Set() };
  const pswKey = () => Object.keys(sh.psw).sort().map((k) => k + sh.psw[k]).join();
  const trs = trainDefs.map((td, i) => ({ i, td, x: td.start.x, y: td.start.y, dir: td.dir, load: td.load, water: td.water || 0, wlog: [], wagons: td.wagons, next: 0,
    t: (td.delay || 0) + 0.5 / td.speed, times: [td.delay || 0], segs: [{ x: td.start.x, y: td.start.y, from: opp(td.dir), to: td.dir, kind: 'start', v: td.speed }], own: new Map() }));
  // Endless loop: the whole state comes back (where every train is, how far apart in time, the
  // switches, the gates). Then the trains go round once more so the child sees it, and stop.
  const seen = new Map();
  let failure = null, loopEnd = Infinity, guard = 0;
  for (; guard < 6000; guard++) {
    const stop = Math.min(loopEnd, failure ? failure.t : Infinity);
    const live = trs.filter((o) => !o.done && o.t < stop);
    if (!live.length) break;
    const tr = live.reduce((a, b) => (b.t < a.t ? b : a));
    if (loopEnd === Infinity) {
      const key = tr.i + '|' + trs.map((o) => (o.done ? 'D' : `${o.x},${o.y},${o.dir},${o.load},${o.water},${o.wagons},${o.next},${Math.round((o.t - tr.t) * 1e6)}`)).join('|') +
        '|' + sh.sw.join('') + pswKey() + '|' + sh.open + '|' + [...sh.stone].join();
      if (seen.has(key)) loopEnd = 2 * tr.t - seen.get(key);
      else seen.set(key, tr.t);
      // Two trains circling with periods that never line up: stop when every moving train has
      // been round the same state three times.
      const own = `${tr.x},${tr.y},${tr.dir},${tr.load},${tr.water},${tr.wagons},${tr.next},${sh.sw.join('')}${pswKey()},${sh.open},${sh.stone.size}`;
      tr.own.set(own, (tr.own.get(own) || 0) + 1);
      if (loopEnd === Infinity && live.every((o) => [...o.own.values()].some((n) => n >= 3))) loopEnd = tr.t;
    }
    const r = stepTrain(tr, sh);
    if (r === 'arrived') { tr.done = true; tr.arrived = true; }
    else if (r) { tr.done = true; if (!failure || tr.t < failure.t) failure = { ...r, who: tr.i, t: tr.t }; }
  }
  if (guard >= 6000) loopEnd = Math.min(...trs.filter((o) => !o.done).map((o) => o.t));
  let out, tEnd;
  if (failure && failure.t <= loopEnd) { out = failure; tEnd = failure.t; }
  else if (loopEnd < Infinity) { out = { result: 'loop' }; tEnd = loopEnd; }
  else { out = { result: 'win' }; tEnd = Math.max(...trs.map((o) => o.t)); }
  const plans = trs.map((o) => ({ ...makePlan(o.td, o.segs, o.times, !!o.arrived), wlog: o.wlog, nextFill: 0 }));
  if (plans.length > 1) {
    const hit = findCollision(plans, tEnd);
    if (hit) { out = { result: 'crash', reason: 'collide', at: hit.at, who: -1 }; tEnd = hit.t; }
  }
  if (herd) {
    const hit = findHerdHit(plans, tEnd);
    if (hit) { out = { result: 'crash', reason: 'herd', at: hit.at, who: hit.who }; tEnd = hit.t; }
  }
  return { ...out, trains: plans, tEnd };
}

// A train's route ready for drawing: segments with their distances and times
function makePlan(td, segs, times, arrived = false) {
  const cum = [0];
  for (const s of segs) cum.push(cum[cum.length - 1] + segLength(s));
  // Wagons coupled or left at stops: the count changes when the train halts there
  const wev = [];
  segs.forEach((s, j) => { if (s.stopEv) wev.push({ ...s.stopEv, t: times[j] }); });
  return { segs, times, cum, total: cum[cum.length - 1], tDone: times[times.length - 1] + segTime(segs[segs.length - 1]),
    sx: td.start.x, sy: td.start.y, sdir: td.dir, wagons: td.wagons, wev, maxWagons: Math.max(td.wagons, ...wev.map((e) => e.wagons)), arrived, dist: 0 };
}

// When the last car of a train has passed segment j (plus a little), or Infinity
function tailClearT(p, j) {
  const end = p.cum[j + 1] + 0.3;
  for (let t = p.times[j]; t <= p.tDone + 0.05; t += 0.02) if (distAt(p, t) - CAR_GAP * wagonsAt(p, t) >= end) return t;
  return Infinity;
}

// How many wagons a train has at time t
function wagonsAt(p, t) {
  let n = p.wagons;
  for (const e of p.wev || []) if (t >= e.t) n = e.wagons;
  return n;
}

// Index of the last entry in a sorted array that is <= v
function lastAtOrBelow(arr, v) {
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m] <= v) lo = m; else hi = m - 1; }
  return lo;
}

// How far along its route a train has come at time t
function distAt(p, t) {
  if (t >= p.tDone) return p.total;
  if (t <= p.times[0]) return 0; // still waiting to leave (delay)
  const i = lastAtOrBelow(p.times, t), s = p.segs[i], u = t - p.times[i];
  if (s.kind === 'stall') { const f = u / STALL_T; return p.cum[i] + segLength(s) * (1 - (1 - f) * (1 - f)); }
  return Math.min(p.cum[i + 1], p.cum[i] + u * segPace(s));
}

// Where the cars of a train are at time t (locomotive first; cars inside a tunnel are left out)
function carsAt(p, t) {
  const d = distAt(p, t), out = [];
  for (let k = 0, n = wagonsAt(p, t); k <= n; k++) { const q = posAt(p, d - CAR_GAP * k); if (!q.hidden) out.push(q); }
  return out;
}

// The herd's lap from the map: the trail cells in walking order, or null (no herd, or the
// trail is not one simple loop)
function buildHerd() {
  if (!L.herd) return null;
  const z = cells.find((c) => c.herdStart);
  const isTrail = (x, y) => { const c = cellAt(x, y); return !!c && !!c.trail; };
  const sides = (c) => [0, 1, 2, 3].filter((d) => isTrail(c.x + DX[d], c.y + DY[d]));
  if (!z || cells.some((c) => c.trail && sides(c).length !== 2)) return null;
  let to = DIR[L.herd.dir];
  if (!sides(z).includes(to)) return null;
  const segs = [];
  let c = z, from = sides(z).find((d) => d !== to);
  for (;;) {
    segs.push({ x: c.x, y: c.y, from, to, kind: 'normal' });
    c = cellAt(c.x + DX[to], c.y + DY[to]); from = opp(to);
    if (c === z) break;
    to = sides(c).find((d) => d !== from);
  }
  const cum = [0];
  for (const sg of segs) cum.push(cum[cum.length - 1] + segLength(sg));
  return { segs, cum, lap: cum[segs.length], d0: segLength(segs[0]) / 2, v: L.herd.speed || 1, len: L.herd.len || 3 };
}

// Where a zebra is (and which way it faces) at distance d along the trail
function herdPose(d) {
  const h = herd, n = h.segs.length;
  const at = (q) => {
    q %= h.lap; if (q < 0) q += h.lap;
    const i = Math.min(n - 1, lastAtOrBelow(h.cum, q));
    return segPoint(h.segs[i], (q - h.cum[i]) / segLength(h.segs[i]));
  };
  const p = at(d), a = at(d - 0.03), b = at(d + 0.03);
  return { x: p.x, y: p.y, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}
// The zebras at time t, the leader first
function herdAt(t) {
  const out = [];
  for (let k = 0; k < herd.len; k++) out.push(herdPose(herd.d0 + t * herd.v - CAR_GAP * k));
  return out;
}

// The first moment a train touches a zebra: { t, at, who } or null
function findHerdHit(plans, tEnd) {
  for (let k = 0; k * COLLIDE_STEP <= tEnd; k++) {
    const t = k * COLLIDE_STEP, zs = herdAt(t);
    for (let i = 0; i < plans.length; i++) {
      for (const ca of carsAt(plans[i], t)) {
        for (const z of zs) {
          if (Math.hypot(ca.x - z.x, ca.y - z.y) < COLLIDE_DIST) return { t, at: { x: (ca.x + z.x) / 2, y: (ca.y + z.y) / 2 }, who: i };
        }
      }
    }
  }
  return null;
}

// The first moment two trains touch: { t, at } or null
function findCollision(plans, tEnd) {
  const reach = (p) => CAR_GAP * (p.maxWagons ?? p.wagons) + COLLIDE_DIST;
  for (let k = 0; k * COLLIDE_STEP <= tEnd; k++) {
    const t = k * COLLIDE_STEP;
    for (let a = 0; a < plans.length; a++) {
      for (let b = a + 1; b < plans.length; b++) {
        const la = posAt(plans[a], distAt(plans[a], t)), lb = posAt(plans[b], distAt(plans[b], t));
        if (Math.hypot(la.x - lb.x, la.y - lb.y) > reach(plans[a]) + reach(plans[b])) continue;
        for (const ca of carsAt(plans[a], t)) {
          for (const cb of carsAt(plans[b], t)) {
            if (Math.hypot(ca.x - cb.x, ca.y - cb.y) < COLLIDE_DIST) return { t, at: { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 } };
          }
        }
      }
    }
  }
  return null;
}

function edgePoint(x, y, s) { return { x: x + 0.5 + DX[s] * 0.5, y: y + 0.5 + DY[s] * 0.5 }; }

function segLength(s) {
  if (s.kind === 'tunnel') return 0.8;
  if (s.kind === 'stall') return 0.4;
  if (s.kind === 'wait') return 0;
  if (s.kind !== 'normal') return 0.5;
  return s.to === opp(s.from) ? 1 : Math.PI / 4;
}

function segPoint(s, t) {
  const cx = s.x + 0.5, cy = s.y + 0.5;
  if (s.kind === 'tunnel') return { x: s.x + 0.5, y: s.y + 0.5, hidden: true };
  if (s.kind === 'tunnelIn') { const e = edgePoint(s.x, s.y, s.from); return { x: e.x + (cx - e.x) * t, y: e.y + (cy - e.y) * t, hidden: t > 0.8 }; }
  if (s.kind === 'tunnelOut') { const e = edgePoint(s.x, s.y, s.to); return { x: cx + (e.x - cx) * t, y: cy + (e.y - cy) * t, hidden: t < 0.2 }; }
  if (s.kind === 'start' || s.kind === 'sigOut') { const e = edgePoint(s.x, s.y, s.to); return { x: cx + (e.x - cx) * t, y: cy + (e.y - cy) * t }; }
  if (s.kind === 'wait') return { x: cx, y: cy };
  if (s.kind === 'stall') { const e = edgePoint(s.x, s.y, s.from); return { x: e.x + (cx - e.x) * t * 0.8, y: e.y + (cy - e.y) * t * 0.8 }; }
  if (s.kind === 'goal' || s.kind === 'collapse' || s.kind === 'sigIn') { const e = edgePoint(s.x, s.y, s.from); return { x: e.x + (cx - e.x) * t, y: e.y + (cy - e.y) * t }; }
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

// Point at distance d along a train's route (behind the start for d < 0: waiting wagons)
function posAt(p, d) {
  if (d <= 0) return { x: p.sx + 0.5 + DX[p.sdir] * d, y: p.sy + 0.5 + DY[p.sdir] * d };
  if (d >= p.total) return segPoint(p.segs[p.segs.length - 1], 1);
  const i = Math.min(p.segs.length - 1, lastAtOrBelow(p.cum, d));
  const len = segLength(p.segs[i]);
  return segPoint(p.segs[i], len ? (d - p.cum[i]) / len : 0);
}

function poseAt(p, d) {
  const q = posAt(p, d);
  const a = posAt(p, d - 0.03), b = posAt(p, d + 0.03);
  return { x: q.x, y: q.y, hidden: !!q.hidden, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}

// How far gate k has opened (0 = closed, 1 = open) at this moment of the run
function gateOpening(k) {
  if (!run || !run.gateEvents) return 0;
  const ev = run.gateEvents.find((e) => e.k === k);
  if (!ev || run.t < ev.t) return 0;
  return Math.min(1, (run.t - ev.t) / 0.6 + (run.ended ? 1 : 0));
}

// Current position of switch k (0 = branch a, 1 = branch b), as seen by the player.
function switchState(k) {
  if (!run || !run.toggles) return 0;
  let n = 0;
  for (const t of run.toggles) if (t.k === k && run.t >= t.t) n++;
  return n % 2;
}

function toggleRun() {
  if (mode === 'build') startRun();
  else { hideOverlay(); stopRun(); }
}

function startRun() {
  const sim = simulate();
  const toggles = [], gateEvents = [];
  const trains = sim.trains.map((p, i) => {
    const loadEvents = [];
    p.segs.forEach((s, j) => {
      const mid = p.times[j] + segTime(s) / 2;
      if (s.toggle !== undefined && s.toggle !== -1) toggles.push({ k: s.toggle, t: mid });
      if (s.lever >= 0) gateEvents.push({ k: s.lever, t: p.times[j] });
      if (s.cargo) loadEvents.push({ ...s.cargo, t: mid, x: s.x, y: s.y });
      if (s.stopEv && s.stopEv.load !== s.stopEv.loadBefore) loadEvents.push({ load: s.stopEv.load, t: p.times[j], quiet: true });
    });
    const mine = sim.who === i || sim.reason === 'collide';
    return { ...p, loadEvents, nextLoad: 0, nextStop: 0, joint: 0, chugT: i * 0.14, puffed: false,
      crash: sim.result === 'crash' && !sim.soft && sim.reason !== 'bridge' && sim.reason !== 'crumbled' && mine,
      stall: sim.reason === 'hill' && mine, sink: (sim.reason === 'bridge' || sim.reason === 'crumbled') && mine };
  });
  // Stone bridges crumble when the last car of the first train has left them
  const stones = [];
  trains.forEach((p) => p.segs.forEach((s, j) => { if (s.stone !== undefined) stones.push({ idx: s.stone, x: s.x, y: s.y, t: tailClearT(p, j), fired: false }); }));
  run = { ...sim, trains, toggles, gateEvents, stones, t: 0, coinsTaken: new Set(), endT: 0, ended: false };
  mode = 'run';
  trains.forEach((tr) => steamPuff(tr, 0));
  Sound.whistle();
  Sound.hiss(0.5);
  updateUI();
}

function stopRun() {
  if (mode === 'build' || mode === 'edit') return;
  mode = 'build';
  run = null;
  particles = particles.filter((p) => p.kind === 'confetti');
  updateUI();
}

function finishRun() {
  mode = 'result';
  updateUI();
  const r = run;
  setTimeout(() => runAchievements(r), 0); // after the stars below are saved
  if (r.result === 'win' && custom) {
    customWin(r); // js/editor.js: player-made levels never pay coins
  } else if (r.result === 'win') {
    const stars = starsForCoins(r.coinsTaken.size, levelCoins(L));
    save.stars[L.id] = Math.max(starsFor(levelIndex), stars);
    const before = save.coins[L.id] || 0, got = r.coinsTaken.size;
    const fresh = Math.max(0, got - before);
    save.coins[L.id] = Math.max(before, got);
    writeSave();
    const extra = fresh ? `+${fresh} ${fresh === 1 ? 'nytt mynt' : 'nya mynt'}!` :
      got ? 'Mynten på den här banan har du redan tagit.' : '';
    const last = levelIndex === LEVELS.length - 1;
    const text = stars === 3 ? 'Alla mynt! Perfekt resa!' :
      `${multi() ? 'Tågen' : 'Tåget'} kom fram! Kan du hitta en väg som tar alla mynt?`;
    const buttons = [{ label: 'Försök igen', alt: true, onClick: () => stopRun() }];
    if (!last) buttons.push({ label: 'Nästa bana ▶', onClick: () => loadLevel(levelIndex + 1) });
    else buttons.push({ label: 'Alla banor', onClick: () => showScreen('levels') });
    showOverlay({ icon: last ? '🏆' : '🎉', title: last && stars === 3 ? 'Du är tågmästare!' : 'Bra jobbat!', stars, text, extra, extraCoin: fresh > 0, buttons });
  } else {
    const dl = r.deliver;
    const msgs = {
      offmap: 'Tåget körde rakt ut från kartan!',
      nopiece: 'Rälsen tog slut. Lägg fler bitar!',
      obstacle: 'Tåget körde in i ett hinder!',
      mismatch: 'Spåren passar inte ihop. Prova att vrida en bit.',
      wrongside: 'Tåget måste komma in på stationen från andra hållet. Titta efter pilen!',
      wrongstation: L.train2 && L.train2.swap ? 'Tåget körde in på fel station! Tågen ska byta station: varje tåg ska till den andra stationen.' :
        'Tåget körde in på fel station! Varje tåg ska till stationen med samma färg.',
      tunnelside: 'Tåget körde in i berget! Spåret måste gå rakt in i tunnelöppningen.',
      gate: 'Bommen var stängd! Kör förbi spaken med samma färg först.',
      crumbled: 'Tåget körde ut där stenbron redan hade rasat! En stenbro håller bara för ett enda tåg: den rasar när tåget har kört över den.',
      bridge: r.bridge && `Bron rasade! Tåget vägde ${r.bridge.weight}, men bron klarar bara ${r.bridge.max}.`,
      hill: r.hill && `Tåget orkade inte uppför backen! Det vägde ${r.hill.weight}, men loket orkar bara dra ${r.hill.max} uppför.`,
      cliffUp: 'Tåget körde in i en bergvägg! Upp på höglandet kommer tåget bara i en backe.',
      cliffDown: 'Tåget körde över kanten! Ner från höglandet kommer tåget bara i en backe.',
      delivery: `Tåget kom fram med ${r.load} av ${dl} ${dl === 1 ? 'låda' : 'lådor'}. Kör förbi en lastplats!`,
      collide: 'Tågen krockade med varandra! Två tåg får inte vara på samma ställe samtidigt.',
      water: r.water && `Vattnet tog slut! Med full tank kan loket köra ${r.water} rutor. Tåget fyller på när det kör på en ruta bredvid ett vattentorn.`,
      stops: r.stop && `Tåget missade hållplats ${r.stop}! Det ska stanna vid hållplatserna i nummerordning, 1, 2, 3 …, innan det kör in på slutstationen.`,
      herd: 'Tåget körde in i zebrorna! Zebrorna går samma väg runt, runt hela tiden. Tåget måste komma förbi när de inte är där.',
    };
    let text = r.result === 'loop' ? 'Tåget åker i cirkel och kommer aldrig fram.' : msgs[r.reason];
    if (multi() && r.who >= 0 && text) {
      // Say which train it was
      const who = `Det ${trainName(r.who)}`;
      text = /^Tåget /.test(text) ? who + text.slice(5) : `${who}: ${text[0].toLowerCase()}${text.slice(1)}`;
    } else if (multi() && r.result === 'loop') text = 'Ett tåg åker i cirkel och kommer aldrig fram.';
    const isLoop = r.result === 'loop';
    const special = { bridge: ['🌊', 'Plask!'], delivery: ['📦', 'Nästan!'], hill: ['⛰️', 'För tungt!'], collide: ['💥', 'Krock!'], herd: ['🦓', 'Akta zebrorna!'], water: ['💧', 'Slut på vatten!'], stops: ['🚏', 'Missad hållplats!'], crumbled: ['🌋', 'Bron var borta!'] }[r.reason];
    showOverlay({
      icon: isLoop ? '🔄' : special ? special[0] : '💥',
      title: isLoop ? 'Runt, runt, runt…' : special ? special[1] : 'Krasch!',
      text,
      buttons: [{ label: 'Bygg vidare', onClick: () => stopRun() }],
    });
  }
}

function updateRun(dt) {
  if (!run || mode !== 'run') return;
  if (!run.ended) {
    run.t = Math.min(run.tEnd, run.t + TRAIN_SPEED * dt);
    run.trains.forEach((tr, ti) => {
      tr.dist = distAt(tr, run.t);
      // Coins: taken when a locomotive passes the middle of a coin cell
      for (let i = 0; i < tr.segs.length; i++) {
        const s = tr.segs[i];
        if (tr.dist < tr.cum[i] + segLength(s) / 2) break;
        const c = cellAt(s.x, s.y);
        const idx = s.y * cols + s.x;
        if (c.coin && !run.coinsTaken.has(idx)) {
          run.coinsTaken.add(idx);
          Sound.coin();
          burst(s.x + 0.5, s.y + 0.5, 'spark', 14);
          updateUI();
        }
      }
      // Stops: a ding when the train halts at its next stop; a clank when wagons couple or uncouple
      while (tr.nextStop < tr.wev.length && run.t >= tr.wev[tr.nextStop].t) {
        const ev = tr.wev[tr.nextStop++], cx = ev.idx % cols, cy = Math.floor(ev.idx / cols);
        const dw = ev.wagons - ev.before;
        Sound.stop(dw);
        const text = dw > 0 ? `+${dw} ${dw === 1 ? 'vagn' : 'vagnar'}` : dw < 0 ? `−${-dw} ${dw === -1 ? 'vagn' : 'vagnar'}` : '✓';
        particles.push({ kind: 'label', text, color: dw > 0 ? '#1e8449' : dw < 0 ? '#ca6f1e' : '#2471a3', x: cx + 0.5, y: cy + 0.15, vx: 0, vy: -0.45, life: 1.4, max: 1.4 });
        if (dw) badgePulse = time;
        updateUI();
      }
      // Load stations: crates on/off when the locomotive passes the middle of the cell
      while (tr.nextLoad < tr.loadEvents.length && run.t >= tr.loadEvents[tr.nextLoad].t) {
        const ev = tr.loadEvents[tr.nextLoad++];
        if (ev.quiet) { updateUI(); continue; }
        const text = ev.changed ? (ev.delta > 0 ? '+1 låda' : '−1 låda') : (ev.delta > 0 ? 'Fullt!' : 'Tomt!');
        const color = ev.changed ? (ev.delta > 0 ? '#1e8449' : '#ca6f1e') : '#7f8c8d';
        particles.push({ kind: 'label', text, color, x: ev.x + 0.5, y: ev.y + 0.15, vx: 0, vy: -0.45, life: 1.4, max: 1.4 });
        if (ev.changed) { Sound.cargo(ev.delta); badgePulse = time; } else Sound.error();
        updateUI();
      }
      // Water: a splash and a full tank where the train drives past a water tower
      while (tr.wlog && tr.nextFill < tr.wlog.length && run.t >= tr.wlog[tr.nextFill].t + 0.5) {
        const ev = tr.wlog[tr.nextFill++];
        if (ev.fill) { burst(ev.x + 0.5, ev.y + 0.5, 'splash', 16); Sound.cargo(1); waterPulse[ti] = time; }
      }
      const moving = tr.dist < tr.total && run.t >= tr.times[0];
      // A late train whistles when it leaves
      if (!tr.left && tr.times[0] > 0 && run.t >= tr.times[0]) { tr.left = true; Sound.whistle(); steamPuff(tr, 0); }
      // Smoke from the chimney: slower puffs uphill
      const seg = tr.segs[tr.joint];
      const pace = !seg ? 1 : seg.kind === 'stall' || waitingAt(tr, run.t) ? 0.3 : segPace(seg);
      tr.chugT -= dt;
      if (moving && tr.chugT <= 0 && trainDefs[ti].speed === 1) {   // an express has no chimney
        tr.chugT = pace < 1 ? 0.42 : 0.28;
        const p = poseAt(tr, tr.dist);
        if (!p.hidden) particles.push({ kind: 'smoke', x: p.x + Math.cos(p.ang) * 0.21, y: p.y + Math.sin(p.ang) * 0.21, vx: (Math.random() - 0.5) * 0.2, vy: -0.4, life: 1.2, max: 1.2, r: 0.08, rgb: smokeColor() });
        if (!p.hidden) Sound.chug();
      }
      // Clickety-clack where the locomotive rolls onto the next piece of track
      while (tr.joint < tr.segs.length - 1 && tr.dist >= tr.cum[tr.joint + 1]) {
        tr.joint++;
        const k = tr.segs[tr.joint].kind;
        if (k !== 'tunnel' && k !== 'wait' && k !== 'sigOut' && !posAt(tr, tr.dist).hidden) Sound.clack();
      }
      // A train that reaches its goal before the other one stops there and waits
      if (tr.arrived && tr.dist >= tr.total && !tr.puffed && run.t < run.tEnd) {
        tr.puffed = true; steamPuff(tr, tr.total); Sound.hiss();
        const g = trainDefs[ti].goal;
        burst(g.x + 0.5, g.y + 0.5, 'confetti', 25);
      }
    });
    for (const q of run.stones) if (!q.fired && run.t >= q.t && q.t <= run.tEnd) {
      q.fired = true; Sound.crumble(); burst(q.x + 0.5, q.y + 0.5, 'rubble', 22);
    }
    if (run.t >= run.tEnd) {
      run.ended = true;
      run.endWall = time;
      const who = run.trains[run.who];
      // steam where trains stop: at the goal, after a soft failure, and other trains braking
      for (const tr of run.trains) {
        if (tr.puffed || !(run.result === 'win' || (run.soft && tr === who) || (multi() && tr !== who))) continue;
        tr.puffed = true; steamPuff(tr, tr.dist);
      }
      if (run.result === 'win' || run.soft) Sound.hiss();
      if (run.result === 'win') {
        Sound.win(); Sound.cheer();
        for (const td of trainDefs) burst(td.goal.x + 0.5, td.goal.y + 0.5, 'confetti', multi() ? 40 : 60);
      }
      else if (run.reason === 'bridge') {
        const p = placed.get(run.bridge.idx);
        Sound.splash(p && p.type === 'steelBridge'); shake = 0.3; burst(run.at.x, run.at.y, 'splash', 45);
      }
      else if (run.reason === 'crumbled') { Sound.sizzle(); shake = 0.3; burst(run.at.x, run.at.y, 'ember', 40); }
      else if (run.reason === 'hill') Sound.stall();
      else if (run.soft) Sound.error();
      else if (run.result === 'crash') { Sound.crash(); shake = 0.5; burst(run.at.x, run.at.y, 'crash', 30); }
      else Sound.error();
    }
  } else {
    run.endT += dt;
    // wheels slipping on the hill: the chimney puffs hard
    const st = run.trains.find((tr) => tr.stall);
    if (st && run.endT < 0.5 && Math.random() < dt * 9) {
      const p = poseAt(st, st.total);
      particles.push({ kind: 'smoke', x: p.x + Math.cos(p.ang) * 0.21, y: p.y + Math.sin(p.ang) * 0.21, vx: (Math.random() - 0.5) * 0.3, vy: -0.6, life: 1, max: 1, r: 0.1, rgb: smokeColor() });
    }
    if (run.endT > (run.reason === 'hill' ? 1.6 : 1.0)) finishRun();
  }
}

// ---------- Particles ----------
function burst(x, y, kind, n) {
  const colors = ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6', '#e67e22'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 0.5 + Math.random() * 2;
    particles.push({
      kind, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === 'confetti' ? 1.5 : kind === 'splash' || kind === 'ember' ? 2.2 : kind === 'rubble' ? 1.2 : 0),
      life: 1 + Math.random() * 0.6, max: 1.6, r: kind === 'crash' ? 0.12 : kind === 'splash' || kind === 'ember' || kind === 'rubble' ? 0.04 + Math.random() * 0.05 : 0.05,
      color: kind === 'spark' ? '#f9e79f' : kind === 'crash' ? (Math.random() < 0.5 ? '#7f8c8d' : '#f39c12') :
        kind === 'splash' ? (Math.random() < 0.5 ? '#eaf6ff' : '#5dade2') :
        kind === 'ember' ? (Math.random() < 0.5 ? '#ffd166' : '#ff6b1a') : kind === 'rubble' ? (Math.random() < 0.5 ? '#8a847d' : '#ff8c2a') : colors[i % colors.length],
      rot: Math.random() * 6,
    });
  }
}
function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === 'confetti') { p.vy += 2.5 * dt; p.rot += dt * 8; }
    if (p.kind === 'splash' || p.kind === 'ember' || p.kind === 'rubble') p.vy += 5 * dt;
    if (p.kind === 'spark' || p.kind === 'crash') { p.vx *= 0.94; p.vy *= 0.94; }
    if (p.kind === 'smoke') p.r += dt * 0.12;
    if (p.kind === 'steam') { p.vx *= 0.92; p.vy *= 0.92; p.r += dt * 0.2; }
  }
  particles = particles.filter((p) => p.life > 0);
}

// ---------- Drawing ----------
// Pseudo-3D look: light comes from the top-left, everything that stands up casts a
// shadow towards the bottom-right, and surfaces get gradients and highlights.
const SH = { x: 0.035, y: 0.05 };  // shadow offset in cells

const STYLES = {
  player: { sleeper: '#9a6a3a', sleeperTop: '#c99863', sleeperSide: '#5a3a1c', ballast: '#c9bb9e', ballastDark: '#8f826b', rail: '#59646c', railTop: '#f2f6f8' },
  fixed: { sleeper: '#a2a7ab', sleeperTop: '#d3d7da', sleeperSide: '#62686d', ballast: '#b0afa9', ballastDark: '#7b7a75', rail: '#3d454b', railTop: '#dfe5e8' },
  dim: { sleeper: '#a2a7ab', sleeperTop: '#c3c7ca', sleeperSide: '#7d8287', ballast: '#b0afa9', ballastDark: '#8e8d88', rail: '#8f979c', railTop: '#b9c0c4' },
  bad: { sleeper: '#c0392b', sleeperTop: '#e6766a', sleeperSide: '#7b241c', ballast: '#f1a9a0', ballastDark: '#c0392b', rail: '#922b21', railTop: '#fadbd8' },
};
const PLAYER_STYLE = STYLES.player;
const FIXED_STYLE = STYLES.fixed;

let bgCanvas = null;               // pre-rendered static ground for the current level
const spriteCache = new Map();     // pre-rendered track tiles

function invalidateGraphics() { bgCanvas = null; spriteCache.clear(); }

// Seeded random numbers so decorations look the same every frame
function rng(seed) { let s = Math.floor(seed * 1e6) || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function roundRect(x, y, w, h, r) { roundRectPath(ctx, x, y, w, h, r); }

// Geometry of one track connection inside a tile at (px, py) of size s
function connGeom(a, b, px, py, s) {
  const cx = px + s / 2, cy = py + s / 2;
  if (b === opp(a)) return { straight: true, horiz: a % 2 === 1, cx, cy };
  const kx = cx + (DX[a] + DX[b]) * s / 2, ky = cy + (DY[a] + DY[b]) * s / 2;
  const a0 = Math.atan2(cy + DY[a] * s / 2 - ky, cx + DX[a] * s / 2 - kx);
  let d = Math.atan2(cy + DY[b] * s / 2 - ky, cx + DX[b] * s / 2 - kx) - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return { straight: false, kx, ky, a0, d, R: s / 2 };
}

function drawBallast(g, G, px, py, s, st, seed) {
  const w = s * 0.66;
  const r = rng(seed);
  g.save();
  g.beginPath();
  if (G.straight) {
    if (G.horiz) g.rect(px, G.cy - w / 2, s, w); else g.rect(G.cx - w / 2, py, w, s);
    const grad = G.horiz ? g.createLinearGradient(0, G.cy - w / 2, 0, G.cy + w / 2) : g.createLinearGradient(G.cx - w / 2, 0, G.cx + w / 2, 0);
    grad.addColorStop(0, st.ballastDark); grad.addColorStop(0.25, st.ballast); grad.addColorStop(0.75, st.ballast); grad.addColorStop(1, st.ballastDark);
    g.fillStyle = grad;
  } else {
    const ccw = G.d < 0;
    g.arc(G.kx, G.ky, G.R + w / 2, G.a0, G.a0 + G.d, ccw);
    g.arc(G.kx, G.ky, G.R - w / 2, G.a0 + G.d, G.a0, !ccw);
    g.closePath();
    const grad = g.createRadialGradient(G.kx, G.ky, G.R - w / 2, G.kx, G.ky, G.R + w / 2);
    grad.addColorStop(0, st.ballastDark); grad.addColorStop(0.25, st.ballast); grad.addColorStop(0.75, st.ballast); grad.addColorStop(1, st.ballastDark);
    g.fillStyle = grad;
  }
  g.fill();
  g.clip();
  // gravel
  for (let k = 0; k < 70; k++) {
    let x, y;
    if (G.straight) {
      const u = r() * s, v = (r() - 0.5) * w;
      x = G.horiz ? px + u : G.cx + v; y = G.horiz ? G.cy + v : py + u;
    } else {
      const ang = G.a0 + G.d * r(), rad = G.R + (r() - 0.5) * w;
      x = G.kx + Math.cos(ang) * rad; y = G.ky + Math.sin(ang) * rad;
    }
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.35)' : 'rgba(60,50,40,.25)';
    g.beginPath(); g.arc(x, y, s * (0.008 + r() * 0.012), 0, 7); g.fill();
  }
  g.restore();
}

// Bridge deck over water. Drawn in a local frame in cell units where the track runs along x
// (vertical bridges are rotated a quarter turn); `sh` is the world shadow direction in it.
function drawDeck(g, G, px, py, s, type) {
  g.save();
  g.translate(px + s / 2, py + s / 2);
  if (!G.horiz) g.rotate(Math.PI / 2);
  g.scale(s, s);
  const sh = G.horiz ? [0.05, 0.08] : [0.08, -0.05];
  if (type === 'steelBridge') drawSteelTruss(g, sh); else if (type === 'stoneBridge') drawStoneArch(g, sh); else drawWoodTrestle(g, sh);
  g.restore();
}

// Stone bridge: an old arch of grey blocks with low parapet walls, a cobbled deck and a few
// cracks (it holds for one train only)
function drawStoneArch(g, sh) {
  const HW = 0.4;
  g.fillStyle = 'rgba(40,5,0,.4)';
  g.fillRect(-0.5, -HW - 0.04 + sh[1], 1, HW * 2 + 0.08);
  // the arch below the deck shows as a darker band in the middle of each side
  g.fillStyle = '#4e4945'; g.fillRect(-0.5, -HW - 0.05, 1, HW * 2 + 0.1);
  // cobbled deck
  const dg = g.createLinearGradient(0, -HW, 0, HW);
  dg.addColorStop(0, '#9b958e'); dg.addColorStop(1, '#7b756f');
  g.fillStyle = dg; g.fillRect(-0.5, -HW, 1, HW * 2);
  g.strokeStyle = 'rgba(50,45,40,.45)'; g.lineWidth = 0.012;
  g.beginPath();
  for (let r = 0; r < 5; r++) {
    const y = -HW + (r + 1) * HW * 2 / 6;
    g.moveTo(-0.5, y); g.lineTo(0.5, y);
    for (let k = 0; k < 5; k++) { const x = -0.5 + ((k + (r % 2) * 0.5) % 5) / 5; g.moveTo(x, y - HW / 3); g.lineTo(x, y); }
  }
  g.stroke();
  // cracks
  g.strokeStyle = 'rgba(30,20,15,.7)'; g.lineWidth = 0.018;
  g.beginPath();
  g.moveTo(-0.18, -HW); g.lineTo(-0.12, -0.2); g.lineTo(-0.2, -0.05); g.lineTo(-0.1, 0.1);
  g.moveTo(0.22, HW); g.lineTo(0.17, 0.22); g.lineTo(0.25, 0.1);
  g.stroke();
  // parapets: a row of big blocks on both edges, with dark joints and a crack or two
  for (const side of [-1, 1]) {
    const y = side * (HW + 0.02), T = 0.13;
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-0.5, y - T / 2 + sh[1] * 0.7, 1, T);
    g.fillStyle = '#4a4440'; g.fillRect(-0.5, y - T / 2, 1, T);
    for (let k = 0; k < 3; k++) {
      const x = -0.5 + k / 3;
      g.fillStyle = ['#b5afa8', '#a39d96', '#aca69f'][(k + (side > 0 ? 1 : 0)) % 3];
      g.fillRect(x + 0.012, y - T / 2 + 0.012, 1 / 3 - 0.024, T - 0.024);
      g.fillStyle = 'rgba(255,240,225,.4)'; g.fillRect(x + 0.012, y - T / 2 + 0.012, 1 / 3 - 0.024, 0.025);
    }
    g.strokeStyle = 'rgba(40,30,25,.8)'; g.lineWidth = 0.014;
    g.beginPath(); g.moveTo(side * 0.1, y - T / 2 + 0.015); g.lineTo(side * 0.13, y); g.lineTo(side * 0.09, y + T / 2 - 0.015); g.stroke();
  }
}

// What is left of a crumbled stone bridge: stumps at both banks, and for a moment blocks
// sinking into the lava. u = time since it crumbled.
function drawRubble(px, py, horiz, u) {
  const s = CS;
  ctx.save();
  ctx.translate(px + s / 2, py + s / 2);
  if (!horiz) ctx.rotate(Math.PI / 2);
  ctx.scale(s, s);
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#5d5853'; ctx.fillRect(side > 0 ? 0.38 : -0.5, -0.4, 0.12, 0.8);
    ctx.fillStyle = '#8a847d'; ctx.fillRect(side > 0 ? 0.4 : -0.5, -0.4, 0.1, 0.8);
    ctx.fillStyle = 'rgba(255,120,30,.5)'; ctx.fillRect(side > 0 ? 0.37 : -0.38, -0.4, 0.015, 0.8);
  }
  if (u < 1.2) {
    const f = u / 1.2;
    for (let k = 0; k < 5; k++) {
      const x = -0.3 + k * 0.15, y = ((k * 37) % 7) / 7 * 0.5 - 0.25, r = 0.09 * (1 - f) + 0.01;
      ctx.save(); ctx.translate(x, y + f * 0.06); ctx.rotate(k + f * (k % 2 ? 2 : -2));
      ctx.globalAlpha = 1 - f * f;
      ctx.fillStyle = k % 2 ? '#8a847d' : '#a39d96'; ctx.fillRect(-r, -r * 0.7, r * 2, r * 1.4);
      ctx.restore();
    }
  }
  // the lava glows where the bridge went down
  const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.4);
  gl.addColorStop(0, `rgba(255,230,120,${(0.5 * Math.max(0, 1 - u / 2)).toFixed(3)})`); gl.addColorStop(1, 'rgba(255,120,30,0)');
  ctx.fillStyle = gl; ctx.fillRect(-0.5, -0.5, 1, 1);
  ctx.restore();
}

// Wooden trestle: timber bents with piles standing in the water, braces along the sides,
// a plank deck and a simple handrail.
function drawWoodTrestle(g, sh) {
  const HW = 0.36;                                  // half width of the deck
  // shadow of the whole bridge on the water
  g.fillStyle = 'rgba(0,35,70,.32)';
  g.fillRect(-0.5, -0.47 + sh[1], 1, 0.94);
  // piles (round posts in the water) and side braces, under the deck
  for (const y of [-0.43, 0.43]) {
    g.fillStyle = '#4a2f16'; g.fillRect(-0.5, y - 0.025, 1, 0.05);           // brace
    g.strokeStyle = 'rgba(40,25,10,.8)'; g.lineWidth = 0.022;
    g.beginPath();
    for (const x0 of [-0.5, 0]) { g.moveTo(x0, y - 0.03); g.lineTo(x0 + 0.5, y + 0.03); }
    g.stroke();
    for (const x of [-0.25, 0.25]) {
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.012;     // ripple round the pile
      g.beginPath(); g.ellipse(x + 0.01, y + 0.02, 0.075, 0.05, 0, 0, 7); g.stroke();
      const pg = g.createRadialGradient(x - 0.015, y - 0.015, 0.005, x, y, 0.05);
      pg.addColorStop(0, '#b88452'); pg.addColorStop(1, '#5a3a1a');
      g.fillStyle = pg; g.beginPath(); g.arc(x, y, 0.045, 0, 7); g.fill();
    }
  }
  // cap beams of the two bents, sticking out on both sides
  for (const x of [-0.25, 0.25]) {
    g.fillStyle = '#5b3a1a'; g.fillRect(x - 0.04, -0.47, 0.08, 0.94);
    g.fillStyle = 'rgba(255,220,170,.3)'; g.fillRect(x - 0.04, -0.47, 0.025, 0.94);
  }
  // deck: planks across the track in slightly different tones
  const tones = ['#a8743f', '#9a6835', '#b07b45', '#946232'];
  for (let k = 0; k < 8; k++) {
    g.fillStyle = tones[k % 4];
    g.fillRect(-0.5 + k / 8, -HW, 1 / 8, HW * 2);
  }
  g.strokeStyle = 'rgba(60,35,12,.6)'; g.lineWidth = 0.012;
  g.beginPath();
  for (let k = 0; k <= 8; k++) { g.moveTo(-0.5 + k / 8, -HW); g.lineTo(-0.5 + k / 8, HW); }
  g.stroke();
  // handrails with posts on both edges
  for (const side of [-1, 1]) {
    const y = side * (HW - 0.025);
    for (let k = 0; k < 4; k++) {
      const x = -0.5 + (k + 0.5) / 4;
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - 0.02 + sh[0] * 0.5, y - 0.02 + sh[1] * 0.5, 0.04, 0.04);
      g.fillStyle = '#4a2f16'; g.fillRect(x - 0.022, y - 0.022, 0.044, 0.044);
    }
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-0.5, y - 0.015 + sh[1] * 0.6, 1, 0.03);
    g.fillStyle = '#7a4f26'; g.fillRect(-0.5, y - 0.016, 1, 0.032);
    g.fillStyle = 'rgba(255,225,180,.45)'; g.fillRect(-0.5, y - 0.016, 1, 0.01);
  }
}

// Steel truss: two blue girders with open triangles (the water shows through) and rivets,
// and a ribbed steel deck between them.
function drawSteelTruss(g, sh) {
  const IN = 0.3, OUT = 0.47;                     // girder band, measured from the centre line
  g.fillStyle = 'rgba(0,35,70,.32)';
  g.fillRect(-0.5, -OUT + sh[1], 1, OUT * 2);
  // deck plate with ribs
  const dg = g.createLinearGradient(0, -IN, 0, IN);
  dg.addColorStop(0, '#9aa7ad'); dg.addColorStop(0.5, '#c3cdd1'); dg.addColorStop(1, '#88959b');
  g.fillStyle = dg; g.fillRect(-0.5, -IN, 1, IN * 2);
  g.strokeStyle = 'rgba(50,60,66,.4)'; g.lineWidth = 0.012;
  g.beginPath();
  for (let k = 0; k <= 6; k++) { g.moveTo(-0.5 + k / 6, -IN); g.lineTo(-0.5 + k / 6, IN); }
  g.stroke();
  for (const side of [-1, 1]) {
    const yIn = side * IN, yOut = side * OUT;
    // open triangles: shadow of the girder on the water seen through the gaps
    g.fillStyle = 'rgba(0,30,60,.25)';
    g.fillRect(-0.5, Math.min(yIn, yOut), 1, OUT - IN);
    // diagonals (Warren truss), then the two chords on top
    g.strokeStyle = '#1d4e7a'; g.lineWidth = 0.035; g.lineCap = 'round';
    g.beginPath();
    for (let k = 0; k <= 4; k++) {
      const x = -0.5 + k / 4, y = k % 2 ? yOut : yIn;
      k ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    g.strokeStyle = 'rgba(160,205,240,.7)'; g.lineWidth = 0.01;
    g.stroke();
    for (const y of [yIn, yOut]) {
      g.fillStyle = '#1f4e79'; g.fillRect(-0.5, y - 0.03, 1, 0.06);
      g.fillStyle = 'rgba(190,225,255,.55)'; g.fillRect(-0.5, y - 0.03, 1, 0.016);
    }
    // rivet plates at the joints
    g.fillStyle = '#16395a';
    for (let k = 0; k <= 4; k++) {
      const x = -0.5 + k / 4, y = k % 2 ? yOut : yIn;
      g.beginPath(); g.arc(x, y, 0.035, 0, 7); g.fill();
    }
    g.fillStyle = 'rgba(220,235,250,.8)';
    for (let k = 0; k < 8; k++) {
      g.beginPath(); g.arc(-0.5 + (k + 0.5) / 8, yIn + side * 0.0, 0.009, 0, 7); g.fill();
      g.beginPath(); g.arc(-0.5 + (k + 0.5) / 8, yOut, 0.009, 0, 7); g.fill();
    }
  }
}

// Round weight-limit sign (white with red ring) showing the heaviest train allowed
function drawLimitSign(g, x, y, r, n) {
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.beginPath(); g.arc(x + r * 0.2, y + r * 0.28, r, 0, 7); g.fill();
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.strokeStyle = '#d62c1a'; g.lineWidth = r * 0.26;
  g.beginPath(); g.arc(x, y, r * 0.86, 0, 7); g.stroke();
  g.fillStyle = '#1b1b1b';
  g.font = `bold ${Math.round(r * 1.15)}px "Trebuchet MS", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(n), x, y + r * 0.06);
}

function drawSleepers(g, G, px, py, s, st) {
  const len = s * 0.6, th = s * 0.1;
  const one = (x, y, ang) => {
    // side face (gives height), body, lit top edge
    g.save(); g.translate(x + s * 0.018, y + s * 0.026); g.rotate(ang);
    g.fillStyle = st.sleeperSide; g.fillRect(-th / 2, -len / 2, th, len);
    g.restore();
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = st.sleeper; g.fillRect(-th / 2, -len / 2, th, len);
    g.fillStyle = st.sleeperTop; g.fillRect(-th / 2, -len / 2, th * 0.35, len);
    g.restore();
  };
  if (G.straight) {
    for (let k = 0; k < 5; k++) {
      const t = (k + 0.5) / 5 * s;
      if (G.horiz) one(px + t, G.cy, 0); else one(G.cx, py + t, Math.PI / 2);
    }
  } else {
    for (let k = 0; k < 4; k++) {
      const ang = G.a0 + G.d * (k + 0.5) / 4;
      one(G.kx + Math.cos(ang) * G.R, G.ky + Math.sin(ang) * G.R, ang - Math.PI / 2);
    }
  }
}

function drawRailPair(g, G, px, py, s, st) {
  const gauge = s * 0.17;
  const layers = [
    ['rgba(0,0,0,.32)', s * 0.075, s * 0.022, s * 0.03],
    [st.rail, s * 0.068, 0, 0],
    [st.railTop, s * 0.024, -s * 0.008, -s * 0.01],
  ];
  for (const [col, w, ox, oy] of layers) {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'butt';
    for (const off of [-gauge, gauge]) {
      g.beginPath();
      if (G.straight) {
        if (G.horiz) { g.moveTo(px, G.cy + off + oy); g.lineTo(px + s, G.cy + off + oy); }
        else { g.moveTo(G.cx + off + ox, py); g.lineTo(G.cx + off + ox, py + s); }
      } else {
        g.arc(G.kx + ox, G.ky + oy, G.R + off, G.a0, G.a0 + G.d, G.d < 0);
      }
      g.stroke();
    }
  }
}

// Full track tile: ballast (or bridge deck), sleepers, rails.
// bridge = null or a bridge piece type ('woodBridge' / 'steelBridge').
function drawTrack(g, conns, px, py, s, st, bridge = null) {
  const geoms = conns.map(([a, b]) => connGeom(a, b, px, py, s));
  geoms.forEach((G, k) => (bridge && G.straight ? drawDeck(g, G, px, py, s, bridge) : drawBallast(g, G, px, py, s, st, 0.37 + k * 0.21)));
  geoms.forEach((G) => drawSleepers(g, G, px, py, s, st));
  geoms.forEach((G) => drawRailPair(g, G, px, py, s, st));
  if (bridge in BRIDGE_MAX && showWeight) drawLimitSign(g, px + s * 0.83, py + s * 0.17, s * 0.14, BRIDGE_MAX[bridge]);
}

function drawPiece(g, p, px, py, s, st) {
  drawTrack(g, connections(p), px, py, s, st, isBridge(p.type) ? p.type : null);
  if (p.type === 'signal') drawSignalPost(g, px, py, s, p.o, false);
  if (isSwitchPiece(p.type)) drawSwitchArrow(g, px, py, s, pieceSwitch(p).a);
}

// Yellow arrow at the end of the branch the next train from the stem takes (any canvas)
function drawSwitchArrow(g, px, py, s, side) {
  const x = px + s * (0.5 + DX[side] * 0.3), y = py + s * (0.5 + DY[side] * 0.3);
  g.save();
  g.translate(x, y); g.rotate(Math.atan2(DY[side], DX[side]));
  g.beginPath(); g.moveTo(s * 0.13, 0); g.lineTo(-s * 0.07, -s * 0.12); g.lineTo(-s * 0.07, s * 0.12); g.closePath();
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.save(); g.translate(s * 0.02, s * 0.03); g.fill(); g.restore();
  g.fillStyle = '#f1c40f'; g.strokeStyle = '#7d6608'; g.lineWidth = Math.max(1, s * 0.025);
  g.fill(); g.stroke();
  g.restore();
}

// A switch the player placed: the branch it is set to in full, the other one faded, and the arrow
function drawPlacedSwitch(p, px, py, idx) {
  const sw = pieceSwitch(p);
  const state = switchState('p' + idx);
  const active = state ? sw.b : sw.a, idle = state ? sw.a : sw.b;
  ctx.globalAlpha = 0.5;
  blitTrack([[sw.stem, idle]], 'player', px, py);
  ctx.globalAlpha = 1;
  blitTrack([[sw.stem, active]], 'player', px, py);
  drawSwitchArrow(ctx, px, py, CS, active);
}

// The segment a train is waiting in at time t (at a signal), or null
function waitingAt(tr, t) {
  const i = lastAtOrBelow(tr.times, t), s = tr.segs[i];
  return s && s.kind === 'wait' && t < tr.times[i] + WAIT_T ? s : null;
}

// Signal beside the track (o = 0: track N-S, 1: track E-W), seen from above: a dark head with
// a red and a green lamp along the track. Red is lit while a train waits at it, otherwise green.
function drawSignalPost(g, px, py, s, o, red) {
  const cx = px + s * (o ? 0.5 : 0.85), cy = py + s * (o ? 0.15 : 0.5);
  const along = o ? [1, 0] : [0, 1];               // the two lamps sit along the track
  const hw = s * 0.17, hh = s * 0.1;               // half length and half width of the head
  const w = o ? hw : hh, h = o ? hh : hw;
  g.save();
  g.fillStyle = 'rgba(0,0,0,.25)';
  roundRectPath(g, cx - w + s * 0.04, cy - h + s * 0.05, w * 2, h * 2, s * 0.05); g.fill();
  g.fillStyle = '#2f3539';
  roundRectPath(g, cx - w, cy - h, w * 2, h * 2, s * 0.05); g.fill();
  g.strokeStyle = '#f4f6f7'; g.lineWidth = s * 0.02;
  roundRectPath(g, cx - w, cy - h, w * 2, h * 2, s * 0.05); g.stroke();
  const lamps = [[-1, [255, 70, 50], red], [1, [60, 220, 90], !red]];
  for (const [side, col, lit] of lamps) {
    const lx = cx + along[0] * side * s * 0.08, ly = cy + along[1] * side * s * 0.08;
    if (lit) {
      const glow = g.createRadialGradient(lx, ly, 0, lx, ly, s * 0.2);
      glow.addColorStop(0, `rgba(${col},.8)`); glow.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = glow; g.beginPath(); g.arc(lx, ly, s * 0.2, 0, 7); g.fill();
    }
    g.fillStyle = lit ? `rgb(${col})` : `rgba(${col.map((v) => Math.round(v * 0.35))},1)`;
    g.beginPath(); g.arc(lx, ly, s * 0.055, 0, 7); g.fill();
    if (lit) { g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(lx - s * 0.016, ly - s * 0.016, s * 0.017, 0, 7); g.fill(); }
  }
  g.restore();
}

// Icon on the piece buttons (bridges are shown over water)
function drawPieceIcon(g, type, o) {
  if (isBridge(type)) {
    const grad = g.createLinearGradient(0, 0, 96, 96);
    const lava = type === 'stoneBridge';
    grad.addColorStop(0, lava ? '#ffb02e' : '#3f97d8'); grad.addColorStop(1, lava ? '#d9420f' : '#2a6fae');
    g.fillStyle = grad; g.fillRect(0, 0, 96, 96);
  }
  drawPiece(g, { type, o }, 0, 0, 96, PLAYER_STYLE);
}

// Cached tile image for a set of connections
function trackSprite(conns, styleName, bridge = null) {
  const key = conns.map((c) => c.join('')).join('|') + styleName + (bridge || '') + CS;
  let spr = spriteCache.get(key);
  if (!spr) {
    const dpr = window.devicePixelRatio || 1;
    spr = document.createElement('canvas');
    spr.width = spr.height = Math.ceil(CS * dpr);
    const g = spr.getContext('2d');
    g.scale(dpr, dpr);
    drawTrack(g, conns, 0, 0, CS, STYLES[styleName], bridge);
    spriteCache.set(key, spr);
  }
  return spr;
}
function blitTrack(conns, styleName, px, py, bridge = null) {
  ctx.drawImage(trackSprite(conns, styleName, bridge), px, py, CS, CS);
}

// ----- Static ground (grass, water, rocks, tree trunks), rendered once per level/size -----
function buildBackground() {
  const s = CS, dpr = window.devicePixelRatio || 1;
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = Math.ceil(cols * s * dpr);
  bgCanvas.height = Math.ceil(rows * s * dpr);
  const g = bgCanvas.getContext('2d');
  g.scale(dpr, dpr);
  const W = cols * s, H = rows * s;
  const th = theme();
  document.body.dataset.world = th.page || ''; // the page around the board matches the world
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, th.ground[0]); grad.addColorStop(1, th.ground[1]);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  for (const c of cells) {
    const px = c.x * s, py = c.y * s, r = rng(c.seed + 0.1);
    if ((c.x + c.y) % 2) { g.fillStyle = 'rgba(255,255,255,.035)'; g.fillRect(px, py, s, s); }
    if (c.high) { g.fillStyle = th.high; g.fillRect(px, py, s, s); }
    // grass blades (or snow sparkles in winter)
    g.lineWidth = Math.max(1, s * 0.014); g.lineCap = 'round';
    for (let k = 0; k < 16; k++) {
      const x = px + r() * s, y = py + r() * s, h = s * (0.03 + r() * 0.04);
      if (th.specks) { // moon dust: small grains instead of grass
        g.fillStyle = r() < 0.5 ? th.blades[0] : th.blades[1]; r();
        g.beginPath(); g.arc(x, y, h * 0.22, 0, 7); g.fill();
        continue;
      }
      g.strokeStyle = r() < 0.5 ? th.blades[0] : th.blades[1];
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * h * 0.6, y - h); g.stroke();
    }
    if (th.paving && c.terrain !== 'water') drawPaving(g, c, px, py, s);
    if (c.terrain === 'water') drawWaterBase(g, c, px, py, s);
  }
  // High ground: shadows on the low ground, then the sloping edges; then what stands on the ground
  for (const c of cells) if (c.high) drawHighShadows(g, c, c.x * s, c.y * s, s);
  for (const c of cells) if (c.high) drawHighEdges(g, c, c.x * s, c.y * s, s);
  for (const c of cells) {
    const px = c.x * s, py = c.y * s;
    const free = c.terrain === 'grass' && !c.fixed && !c.station && !c.portal && !c.sw && !c.cargo && !c.stop && !c.gate && !c.lever && !c.ramp;
    if (free && th.leaves) drawLeaves(g, c, px, py, s);
    else if (free && th.flowers && c.seed > 0.55) drawFlower(g, c, px, py, s);
    else if (free && th.tufts && c.seed > 0.55) drawTuft(g, c, px, py, s);
    else if (free && th.pebbles) drawPebbles(g, c, px, py, s);
    else if (free && th.craters && c.seed > 0.4) drawCrater(g, c, px, py, s);
    else if (free && th.cracks && c.seed > 0.4) drawLavaCrack(g, c, px, py, s);
    if (c.terrain === 'rock' && !th.paving) drawRock(g, c, px, py, s);
    if (c.terrain === 'tree') drawTreeBase(g, c, px, py, s);
    if (nearTower.has(c.y * cols + c.x) && c.terrain === 'grass' && !c.station) {
      // next to a water tower: a soft blue patch where the train fills up
      g.fillStyle = 'rgba(70,160,230,.18)';
      g.beginPath(); g.roundRect ? g.roundRect(px + s * 0.06, py + s * 0.06, s * 0.88, s * 0.88, s * 0.14) : g.rect(px + s * 0.06, py + s * 0.06, s * 0.88, s * 0.88); g.fill();
      g.strokeStyle = 'rgba(70,160,230,.45)'; g.setLineDash([s * 0.06, s * 0.05]); g.lineWidth = Math.max(1, s * 0.015); g.stroke(); g.setLineDash([]);
    }
    if (c.portal) {
      g.fillStyle = 'rgba(0,0,0,.22)';
      g.beginPath(); g.ellipse(px + s * 0.58, py + s * 0.6, s * 0.46, s * 0.42, 0, 0, 7); g.fill();
    }
  }
  if (th.paving) drawBuildings(g, s);
  if (th.dusk) { // evening light: warm from the top-left, blue towards the bottom-right
    const dg = g.createLinearGradient(0, 0, W, H);
    dg.addColorStop(0, 'rgba(255,170,90,.16)'); dg.addColorStop(1, 'rgba(70,60,150,.2)');
    g.fillStyle = dg; g.fillRect(0, 0, W, H);
  }
}

// ----- Storstaden -----
// Paving stones: a tile grid in every cell, now and then a manhole cover or a drain
function drawPaving(g, c, px, py, s) {
  g.strokeStyle = 'rgba(80,70,60,.16)'; g.lineWidth = Math.max(1, s * 0.01);
  g.beginPath();
  for (let k = 1; k < 4; k++) {
    g.moveTo(px, py + s * k / 4); g.lineTo(px + s, py + s * k / 4);
    const off = (k % 2) * s / 8;  // bricks: every other row shifted
    for (let j = 0; j < 4; j++) { const x = px + off + s * j / 4; g.moveTo(x, py + s * (k - 1) / 4); g.lineTo(x, py + s * k / 4); }
  }
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);
  const free = c.terrain === 'grass' && !c.fixed && !c.station && !c.portal && !c.sw && !c.cargo && !c.stop && !c.gate && !c.lever && !c.ramp;
  if (!free) return;
  if (c.seed > 0.86) { // manhole cover
    const x = px + s * 0.5, y = py + s * 0.5, R = s * 0.15;
    g.fillStyle = '#6f6a66'; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
    g.strokeStyle = 'rgba(30,25,20,.45)'; g.lineWidth = Math.max(1, s * 0.012);
    g.beginPath(); g.arc(x, y, R * 0.7, 0, 7); g.moveTo(x - R * 0.7, y); g.lineTo(x + R * 0.7, y); g.moveTo(x, y - R * 0.7); g.lineTo(x, y + R * 0.7); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.arc(x, y, R, Math.PI, Math.PI * 1.5); g.stroke();
  } else if (c.seed > 0.74) { // drain grate
    const x = px + s * 0.3, y = py + s * 0.62;
    g.fillStyle = '#5d5853'; g.fillRect(x, y, s * 0.2, s * 0.1);
    g.strokeStyle = 'rgba(20,15,10,.6)'; g.lineWidth = Math.max(1, s * 0.01);
    g.beginPath(); for (let k = 1; k < 5; k++) { g.moveTo(x + s * 0.04 * k, y); g.lineTo(x + s * 0.04 * k, y + s * 0.1); } g.stroke();
  }
}

// Roof colours of the houses in Storstaden: [lit slope, end slope, slope in shade]
const ROOFS = [['#e08a5c', '#b3593a', '#8a3f27'], ['#c9654a', '#9c4431', '#73301f'], ['#b97a52', '#8e5634', '#663b22'],
  ['#8f98a3', '#68717c', '#4c535c'], ['#d69a5a', '#a8713a', '#7c5226']];
function buildingOf(c) {
  // the smallest cell index of the connected rock cells (cached per cell)
  if (c.block !== undefined) return c.block;
  const seen = [c], ids = [c.y * cols + c.x];
  for (let k = 0; k < seen.length; k++) {
    for (let side = 0; side < 4; side++) {
      const n = cellAt(seen[k].x + DX[side], seen[k].y + DY[side]);
      if (n && n.terrain === 'rock' && !seen.includes(n)) { seen.push(n); ids.push(n.y * cols + n.x); }
    }
  }
  const b = Math.min(...ids);
  for (const n of seen) n.block = b;
  return b;
}
// One roof slope: fill, then rows of tiles parallel to the eave (rows along the x or y axis)
function drawRoofSlope(g, pts, fill, along, s) {
  g.save();
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) g.lineTo(x, y);
  g.closePath(); g.fillStyle = fill; g.fill(); g.clip();
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const row = s * 0.085, tile = s * 0.07;
  g.lineWidth = Math.max(1, s * 0.012);
  if (along === 'x') {
    for (let y = y0 + row, k = 0; y < y1; y += row, k++) {
      g.strokeStyle = 'rgba(60,20,10,.35)'; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      g.strokeStyle = 'rgba(255,235,210,.18)'; g.beginPath(); g.moveTo(x0, y - row * 0.45); g.lineTo(x1, y - row * 0.45); g.stroke();
      g.strokeStyle = 'rgba(60,20,10,.22)'; g.beginPath();
      for (let x = x0 + (k % 2) * tile / 2; x < x1; x += tile) { g.moveTo(x, y - row); g.lineTo(x, y); }
      g.stroke();
    }
  } else {
    for (let x = x0 + row, k = 0; x < x1; x += row, k++) {
      g.strokeStyle = 'rgba(60,20,10,.35)'; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
      g.strokeStyle = 'rgba(255,235,210,.18)'; g.beginPath(); g.moveTo(x - row * 0.45, y0); g.lineTo(x - row * 0.45, y1); g.stroke();
      g.strokeStyle = 'rgba(60,20,10,.22)'; g.beginPath();
      for (let y = y0 + (k % 2) * tile / 2; y < y1; y += tile) { g.moveTo(x - row, y); g.lineTo(x, y); }
      g.stroke();
    }
  }
  g.restore();
}

// All houses of the level. Each group of neighbouring rock cells is one building with one roof
// colour; it is split into rectangles (largest first) and every rectangle gets its own pitched
// roof, so each ridge runs straight along its rectangle. Where a rectangle meets another part
// of the same building it has no eave and no hipped end; a square wing has its ridge pointing
// into the building. Shadows first, so no roof lies under another house's shadow.
function drawBuildings(g, s) {
  const rock = (x, y) => { const c = cellAt(x, y); return !!c && c.terrain === 'rock'; };
  g.fillStyle = 'rgba(30,25,50,.3)';
  g.beginPath();
  for (const c of cells) {
    if (c.terrain !== 'rock') continue;
    const px = c.x * s, py = c.y * s;
    if (!rock(c.x, c.y + 1)) g.rect(px + s * 0.12, py + s * 0.94, s, s * 0.16);
    if (!rock(c.x + 1, c.y)) g.rect(px + s * 0.94, py + s * 0.12, s * 0.16, s);
  }
  g.fill();
  const rects = [];
  const left = new Set(cells.filter((c) => c.terrain === 'rock').map((c) => c.y * cols + c.x));
  const free = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && left.has(y * cols + x);
  while (left.size) {
    let best = null;
    for (const i of left) {
      const x = i % cols, y = Math.floor(i / cols);
      for (let w = 1; free(x + w - 1, y); w++) {
        for (let h = 1; ; h++) {
          let ok = true;
          for (let k = 0; k < w && ok; k++) ok = free(x + k, y + h - 1);
          if (!ok) break;
          const better = !best || w * h > best.w * best.h || (w * h === best.w * best.h && Math.max(w, h) > Math.max(best.w, best.h));
          if (better) best = { x, y, w, h };
        }
      }
    }
    for (let dy = 0; dy < best.h; dy++) for (let dx = 0; dx < best.w; dx++) left.delete((best.y + dy) * cols + best.x + dx);
    best.b = buildingOf(cellAt(best.x, best.y));
    rects.push(best);
  }
  rects.sort((a, b) => a.w * a.h - b.w * b.h).forEach((r) => drawRoof(g, r, s));
}

function drawRoof(g, r, s) {
  const same = (x, y) => { const c = cellAt(x, y); return !!c && c.terrain === 'rock' && buildingOf(c) === r.b; };
  const touch = (side) => {
    for (let k = 0; k < (side % 2 ? r.h : r.w); k++) {
      const x = side === E ? r.x + r.w : side === W ? r.x - 1 : r.x + k;
      const y = side === S ? r.y + r.h : side === N ? r.y - 1 : r.y + k;
      if (same(x, y)) return true;
    }
    return false;
  };
  const tN = touch(N), tE = touch(E), tS = touch(S), tW = touch(W);
  const ins = s * 0.06;
  const x0 = r.x * s + (tW ? 0 : ins), y0 = r.y * s + (tN ? 0 : ins);
  const x1 = (r.x + r.w) * s - (tE ? 0 : ins), y1 = (r.y + r.h) * s - (tS ? 0 : ins);
  let horiz;
  if (r.w !== r.h) horiz = r.w > r.h;
  else if ((tE || tW) !== (tN || tS)) horiz = tE || tW;      // a wing: ridge into the building
  else horiz = hash(r.b + r.x * 0.37 + r.y * 0.11) < 0.5;
  const [lit, mid, dark] = ROOFS[Math.floor(hash(r.b) * ROOFS.length)];
  if (horiz) {
    const ry = (y0 + y1) / 2, d = (y1 - y0) / 2;
    const rx0 = tW ? x0 : Math.min(x0 + d, (x0 + x1) / 2), rx1 = tE ? x1 : Math.max(x1 - d, (x0 + x1) / 2);
    drawRoofSlope(g, [[x0, y0], [x1, y0], [rx1, ry], [rx0, ry]], lit, 'x', s);
    drawRoofSlope(g, [[rx0, ry], [rx1, ry], [x1, y1], [x0, y1]], dark, 'x', s);
    if (!tW) drawRoofSlope(g, [[x0, y0], [rx0, ry], [x0, y1]], lit, 'y', s);
    if (!tE) drawRoofSlope(g, [[x1, y0], [x1, y1], [rx1, ry]], mid, 'y', s);
    g.strokeStyle = 'rgba(70,25,10,.35)'; g.lineWidth = Math.max(1, s * 0.012);
    g.beginPath();
    if (!tW) { g.moveTo(x0, y0); g.lineTo(rx0, ry); g.lineTo(x0, y1); }
    if (!tE) { g.moveTo(x1, y0); g.lineTo(rx1, ry); g.lineTo(x1, y1); }
    g.stroke();
    g.strokeStyle = 'rgba(255,240,220,.5)'; g.lineWidth = Math.max(1, s * 0.025);
    g.beginPath(); g.moveTo(rx0, ry); g.lineTo(rx1, ry); g.stroke();
  } else {
    const rx = (x0 + x1) / 2, d = (x1 - x0) / 2;
    const ry0 = tN ? y0 : Math.min(y0 + d, (y0 + y1) / 2), ry1 = tS ? y1 : Math.max(y1 - d, (y0 + y1) / 2);
    drawRoofSlope(g, [[x0, y0], [rx, ry0], [rx, ry1], [x0, y1]], lit, 'y', s);
    drawRoofSlope(g, [[rx, ry0], [x1, y0], [x1, y1], [rx, ry1]], dark, 'y', s);
    if (!tN) drawRoofSlope(g, [[x0, y0], [x1, y0], [rx, ry0]], lit, 'x', s);
    if (!tS) drawRoofSlope(g, [[x0, y1], [rx, ry1], [x1, y1]], mid, 'x', s);
    g.strokeStyle = 'rgba(70,25,10,.35)'; g.lineWidth = Math.max(1, s * 0.012);
    g.beginPath();
    if (!tN) { g.moveTo(x0, y0); g.lineTo(rx, ry0); g.lineTo(x1, y0); }
    if (!tS) { g.moveTo(x0, y1); g.lineTo(rx, ry1); g.lineTo(x1, y1); }
    g.stroke();
    g.strokeStyle = 'rgba(255,240,220,.5)'; g.lineWidth = Math.max(1, s * 0.025);
    g.beginPath(); g.moveTo(rx, ry0); g.lineTo(rx, ry1); g.stroke();
  }
  // eaves: a thin dark edge where the roof ends at the street
  g.strokeStyle = 'rgba(50,20,10,.45)'; g.lineWidth = Math.max(1, s * 0.015);
  g.beginPath();
  if (!tN) { g.moveTo(x0, y0); g.lineTo(x1, y0); }
  if (!tS) { g.moveTo(x0, y1); g.lineTo(x1, y1); }
  if (!tW) { g.moveTo(x0, y0); g.lineTo(x0, y1); }
  if (!tE) { g.moveTo(x1, y0); g.lineTo(x1, y1); }
  g.stroke();
  const seed = hash(r.b * 3.1 + r.x + r.y * 7);
  if (seed > 0.35) { // a brick chimney on the lit slope, with its shadow
    const t = 0.25 + seed * 0.5;
    const cx = horiz ? x0 + (x1 - x0) * t : x0 + (x1 - x0) * 0.27;
    const cy = horiz ? y0 + (y1 - y0) * 0.27 : y0 + (y1 - y0) * t;
    const w = s * 0.13;
    g.fillStyle = 'rgba(30,20,20,.35)'; g.fillRect(cx - w / 2 + s * 0.05, cy - w / 2 + s * 0.06, w, w);
    g.fillStyle = '#9a4a36'; g.fillRect(cx - w / 2, cy - w / 2, w, w);
    g.fillStyle = '#3a2a26'; g.fillRect(cx - w * 0.28, cy - w * 0.28, w * 0.56, w * 0.56);
    g.strokeStyle = 'rgba(255,220,200,.35)'; g.lineWidth = Math.max(1, s * 0.01);
    g.strokeRect(cx - w / 2, cy - w / 2, w, w);
  }
}

// ----- High ground -----
// A raised plateau, lit from the top-left like everything else: along every edge that drops
// to low ground the plateau has a sloping bevel, light on its north and west sides and in shade
// on its south and east sides, and it throws a soft shadow onto the low ground to the
// south-east. Nothing is drawn where a ramp leads up onto the edge.
const BEVEL = 0.17;   // width of the sloping edge (cells)
const lowBeside = (c, side) => {
  const n = cellAt(c.x + DX[side], c.y + DY[side]);
  return !!n && !n.high && !(n.ramp && n.rampUp === opp(side));
};
const litSide = (side) => side === N || side === W;

// Shadow of the plateau on the low ground beside it (south and east edges only)
function drawHighShadows(g, c, px, py, s) {
  for (const side of [S, E]) {
    if (!lowBeside(c, side)) continue;
    const d = s * (side === S ? 0.3 : 0.22);
    const x0 = side === E ? px + s : px + s * 0.06, y0 = side === S ? py + s : py + s * 0.08;
    const gr = side === S ? g.createLinearGradient(0, y0, 0, y0 + d) : g.createLinearGradient(x0, 0, x0 + d, 0);
    gr.addColorStop(0, 'rgba(20,30,10,.3)'); gr.addColorStop(1, 'rgba(20,30,10,0)');
    g.fillStyle = gr;
    if (side === S) g.fillRect(x0, y0, s, d); else g.fillRect(x0, y0, d, s);
  }
}

// One sloping edge band of a high cell. Its ends are mitred where the next side is an edge too.
function drawBevel(g, px, py, s, side, mitreA, mitreB) {
  const th = theme(), b = s * BEVEL;
  // outer edge from corner A to corner B (clockwise), then the inner edge back
  const corners = { [N]: [[px, py], [px + s, py]], [E]: [[px + s, py], [px + s, py + s]],
    [S]: [[px + s, py + s], [px, py + s]], [W]: [[px, py + s], [px, py]] }[side];
  const ix = -DX[side] * b, iy = -DY[side] * b;               // inwards
  const [a, c] = corners;
  const along = [(c[0] - a[0]) / s, (c[1] - a[1]) / s];
  const a2 = [a[0] + ix + (mitreA ? along[0] * b : 0), a[1] + iy + (mitreA ? along[1] * b : 0)];
  const c2 = [c[0] + ix - (mitreB ? along[0] * b : 0), c[1] + iy - (mitreB ? along[1] * b : 0)];
  const gr = g.createLinearGradient(a[0], a[1], a[0] + ix, a[1] + iy);
  const col = litSide(side) ? th.bevel[0] : th.bevel[1];
  gr.addColorStop(0, col); gr.addColorStop(1, col.replace(/[\d.]+\)$/, (m) => (parseFloat(m) * 0.45).toFixed(2) + ')'));
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(c[0], c[1]); g.lineTo(c2[0], c2[1]); g.lineTo(a2[0], a2[1]); g.closePath(); g.fill();
  // crisp line at the foot of the slope, and a soft one where the slope meets the top
  g.lineCap = 'butt';
  g.strokeStyle = 'rgba(40,50,20,.45)'; g.lineWidth = Math.max(1, s * 0.016);
  g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(c[0], c[1]); g.stroke();
  g.strokeStyle = litSide(side) ? 'rgba(255,255,230,.55)' : 'rgba(40,50,20,.18)';
  g.beginPath(); g.moveTo(a2[0], a2[1]); g.lineTo(c2[0], c2[1]); g.stroke();
}

function drawHighEdges(g, c, px, py, s) {
  const low = [N, E, S, W].map((d) => lowBeside(c, d));
  for (const side of [N, E, S, W]) {
    if (low[side]) drawBevel(g, px, py, s, side, low[(side + 3) % 4], low[(side + 1) % 4]);
  }
}

// Ramp: fixed track on a slope that climbs towards `up`. The slope gets lighter towards the top
// (where it is as high as the plateau), and its sides slope down like the plateau's edges,
// from nothing at the foot to the full bevel at the top. lowAt(side) = the ground beside it is
// low. sign = show the weight limit at the foot.
function drawRampAt(g, px, py, s, up, sign, lowAt = () => true) {
  const th = theme(), b = s * BEVEL;
  const fx = px + s / 2 - DX[up] * s / 2, fy = py + s / 2 - DY[up] * s / 2;
  const tx = px + s / 2 + DX[up] * s / 2, ty = py + s / 2 + DY[up] * s / 2;
  // the slope faces the light when it climbs towards the south or east
  const facing = up === S || up === E;
  const sl = g.createLinearGradient(fx, fy, tx, ty);
  sl.addColorStop(0, 'rgba(255,255,255,0)');
  sl.addColorStop(1, th.high);
  g.fillStyle = sl; g.fillRect(px, py, s, s);
  g.fillStyle = facing ? 'rgba(255,255,220,.14)' : 'rgba(40,50,20,.12)';
  g.fillRect(px, py, s, s);
  // side slopes and their shadows
  const horiz = up === E || up === W;
  for (const side of horiz ? [N, S] : [W, E]) {
    if (!lowAt(side)) continue;
    const corner = (end) => {               // end 0 = foot, 1 = top, on the outer edge of this side
      const ex = end ? tx : fx, ey = end ? ty : fy;
      return [ex + DX[side] * s / 2, ey + DY[side] * s / 2];
    };
    const [ax, ay] = corner(0), [cx, cy] = corner(1);
    const ix = -DX[side] * b, iy = -DY[side] * b;
    if (side === S || side === E) {         // shadow on the low ground, growing towards the top
      const d = s * (side === S ? 0.3 : 0.22);
      g.save();
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(cx, cy); g.lineTo(cx + DX[side] * d, cy + DY[side] * d); g.closePath(); g.clip();
      const gr = g.createLinearGradient(ax, ay, ax + DX[side] * d, ay + DY[side] * d);
      gr.addColorStop(0, 'rgba(20,30,10,.3)'); gr.addColorStop(1, 'rgba(20,30,10,0)');
      g.fillStyle = gr; g.fillRect(px - s, py - s, s * 3, s * 3);
      g.restore();
    }
    const col = litSide(side) ? th.bevel[0] : th.bevel[1];
    g.fillStyle = col;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(cx, cy); g.lineTo(cx + ix, cy + iy); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(40,50,20,.45)'; g.lineWidth = Math.max(1, s * 0.016);
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(cx, cy); g.stroke();
  }
  drawTrack(g, [[up, opp(up)]], px, py, s, STYLES.fixed);
  if (sign) {
    // upright sign at the foot of the ramp, on its left side when climbing
    const a = Math.atan2(DY[up], DX[up]), lx = -0.3, ly = -0.3;
    const x = px + s / 2 + (lx * Math.cos(a) - ly * Math.sin(a)) * s, y = py + s / 2 + (lx * Math.sin(a) + ly * Math.cos(a)) * s;
    drawLimitSign(g, x, y, s * 0.14, CLIMB_MAX);
  }
}

// Autumn: a few fallen leaves
function drawLeaves(g, c, px, py, s) {
  const r = rng(c.seed + 0.3);
  const cols = ['#d35400', '#e67e22', '#c0392b', '#f1c40f'];
  for (let k = 0; k < 3; k++) {
    g.save();
    g.translate(px + s * (0.15 + r() * 0.7), py + s * (0.15 + r() * 0.7)); g.rotate(r() * 6);
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    g.beginPath(); g.ellipse(0, 0, s * 0.045, s * 0.022, 0, 0, 7); g.fill();
    g.restore();
  }
}

// Savannen: a tuft of tall, dry grass (seen a little from the side, leaning in the wind)
function drawTuft(g, c, px, py, s) {
  const r = rng(c.seed + 0.2);
  const x = px + s * (0.2 + r() * 0.6), y = py + s * (0.3 + r() * 0.55);
  g.fillStyle = 'rgba(90,60,10,.18)';
  g.beginPath(); g.ellipse(x + s * 0.03, y + s * 0.01, s * 0.08, s * 0.03, 0, 0, 7); g.fill();
  g.lineCap = 'round'; g.lineWidth = Math.max(1, s * 0.014);
  for (let k = 0; k < 9; k++) {
    const a = -Math.PI / 2 + (k - 4) * 0.17 + 0.15, h = s * (0.1 + r() * 0.07);
    g.strokeStyle = k % 3 ? '#b8913c' : '#f3dd8c';
    g.beginPath(); g.moveTo(x + (k - 4) * s * 0.006, y);
    g.quadraticCurveTo(x + Math.cos(a) * h * 0.5, y + Math.sin(a) * h * 0.6, x + Math.cos(a) * h + s * 0.02, y + Math.sin(a) * h);
    g.stroke();
  }
}

// Öknen: small pebbles, now and then a dry bush
function drawPebbles(g, c, px, py, s) {
  const r = rng(c.seed + 0.6);
  if (c.seed > 0.78) {
    const x = px + s * (0.25 + r() * 0.5), y = py + s * (0.25 + r() * 0.5);
    g.strokeStyle = '#8a7a3a'; g.lineWidth = Math.max(1, s * 0.012); g.lineCap = 'round';
    for (let k = 0; k < 9; k++) {
      const a = Math.PI * (1.1 + k * 0.1);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * s * 0.08, y + Math.sin(a) * s * 0.07); g.stroke();
    }
  }
  for (let k = 0; k < 2; k++) {
    const x = px + s * (0.1 + r() * 0.8), y = py + s * (0.1 + r() * 0.8), rr = s * (0.015 + r() * 0.015);
    g.fillStyle = 'rgba(90,50,20,.2)'; g.beginPath(); g.ellipse(x + rr * 0.4, y + rr * 0.5, rr, rr * 0.8, 0, 0, 7); g.fill();
    g.fillStyle = r() < 0.5 ? '#c98d5a' : '#e8c79c'; g.beginPath(); g.ellipse(x, y, rr, rr * 0.8, 0, 0, 7); g.fill();
  }
}

// Månen: a crater, lit from the top-left (so its far wall at the bottom-right is bright)
// Vulkanen: a glowing crack in the basalt
function drawLavaCrack(g, c, px, py, s) {
  const r = rng(c.seed + 0.9), pts = [];
  let x = px + s * (0.15 + r() * 0.2), y = py + s * (0.2 + r() * 0.6);
  for (let k = 0; k < 4; k++) { pts.push([x, y]); x += s * (0.12 + r() * 0.08); y += s * (r() - 0.5) * 0.25; }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [w, col] of [[0.06, 'rgba(255,90,20,.18)'], [0.025, 'rgba(40,12,5,.8)'], [0.011, 'rgba(255,180,60,.9)']]) {
    g.strokeStyle = col; g.lineWidth = Math.max(1, s * w);
    g.beginPath(); pts.forEach(([a, b], k) => (k ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke();
  }
}

function drawCrater(g, c, px, py, s) {
  const r = rng(c.seed + 0.8), R = s * (0.08 + r() * 0.12);
  const x = px + s * 0.5 + (r() - 0.5) * (s - 2.6 * R), y = py + s * 0.5 + (r() - 0.5) * (s - 2.6 * R);
  g.fillStyle = 'rgba(255,255,255,.35)';
  g.beginPath(); g.ellipse(x - R * 0.08, y - R * 0.1, R * 1.18, R * 1.08, 0, 0, 7); g.fill();
  const gr = g.createLinearGradient(x - R, y - R, x + R, y + R);
  gr.addColorStop(0, 'rgba(60,60,80,.45)'); gr.addColorStop(0.6, 'rgba(120,120,135,.2)'); gr.addColorStop(1, 'rgba(255,255,255,.4)');
  g.fillStyle = gr;
  g.beginPath(); g.ellipse(x, y, R, R * 0.9, 0, 0, 7); g.fill();
}

function drawFlower(g, c, px, py, s) {
  const fx = px + s * (0.2 + c.seed * 0.6), fy = py + s * (0.2 + hash(c.seed * 9) * 0.6);
  g.fillStyle = 'rgba(0,0,0,.15)';
  g.beginPath(); g.ellipse(fx + s * 0.015, fy + s * 0.025, s * 0.05, s * 0.03, 0, 0, 7); g.fill();
  g.fillStyle = c.seed > 0.8 ? '#ffffff' : '#f7dc6f';
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2;
    g.beginPath(); g.arc(fx + Math.cos(a) * s * 0.03, fy + Math.sin(a) * s * 0.03, s * 0.022, 0, 7); g.fill();
  }
  g.fillStyle = '#e67e22';
  g.beginPath(); g.arc(fx, fy, s * 0.016, 0, 7); g.fill();
}

function isWater(x, y) { const c = cellAt(x, y); return c && c.terrain === 'water'; }

function drawWaterBase(g, c, px, py, s) {
  const th = theme();
  const grad = g.createLinearGradient(px, py, px + s, py + s);
  grad.addColorStop(0, th.water[0]); grad.addColorStop(1, th.water[1]);
  g.fillStyle = grad; g.fillRect(px, py, s, s);
  if (th.chasm) {
    // a deep crevasse: crystals glow far down in the dark
    const r = rng(c.seed + 0.7);
    for (let k = 0; k < 3; k++) {
      const x = px + s * (0.2 + r() * 0.6), y = py + s * (0.2 + r() * 0.6), rr = s * (0.04 + r() * 0.04);
      const cg = g.createRadialGradient(x, y, 0, x, y, rr * 3);
      cg.addColorStop(0, 'rgba(170,120,255,.55)'); cg.addColorStop(1, 'rgba(120,80,255,0)');
      g.fillStyle = cg; g.fillRect(x - rr * 3, y - rr * 3, rr * 6, rr * 6);
      g.fillStyle = k % 2 ? '#b99cff' : '#7fe0ff';
      g.beginPath(); g.moveTo(x, y - rr); g.lineTo(x + rr * 0.5, y); g.lineTo(x, y + rr); g.lineTo(x - rr * 0.5, y); g.closePath(); g.fill();
    }
  }
  if (th.lava) {
    // dark crust floating on the lava
    const r = rng(c.seed + 0.7);
    for (let k = 0; k < 3; k++) {
      const x = px + s * (0.15 + r() * 0.7), y = py + s * (0.15 + r() * 0.7), rr = s * (0.06 + r() * 0.07);
      g.fillStyle = 'rgba(120,30,8,.45)';
      g.beginPath();
      for (let j = 0; j < 6; j++) { const a = j / 6 * Math.PI * 2 + r(), q = rr * (0.7 + r() * 0.4); j ? g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q) : g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
      g.closePath(); g.fill();
    }
  }
  if (th.ice) {
    // a few thin ice floes (it is still water: only bridges can be built here)
    const r = rng(c.seed + 0.7);
    g.fillStyle = 'rgba(235,245,255,.55)';
    for (let k = 0; k < 2; k++) { g.beginPath(); g.ellipse(px + s * (0.25 + r() * 0.5), py + s * (0.25 + r() * 0.5), s * 0.1, s * 0.05, r() * 3, 0, 7); g.fill(); }
  }
  // Sunken edges where the water meets land: dark inner shadow + light bank
  for (let side = 0; side < 4; side++) {
    if (isWater(c.x + DX[side], c.y + DY[side])) continue;
    const band = s * 0.16;
    let gr;
    if (side === N) gr = g.createLinearGradient(0, py, 0, py + band);
    if (side === S) gr = g.createLinearGradient(0, py + s, 0, py + s - band);
    if (side === W) gr = g.createLinearGradient(px, 0, px + band, 0);
    if (side === E) gr = g.createLinearGradient(px + s, 0, px + s - band, 0);
    const strong = side === N || side === W; // the bank in the light direction throws a shadow
    const ec = th.lava ? '90,15,0' : '0,30,60';
    gr.addColorStop(0, `rgba(${ec},${strong ? 0.5 : 0.25})`); gr.addColorStop(1, `rgba(${ec},0)`);
    g.fillStyle = gr;
    if (side === N) g.fillRect(px, py, s, band);
    if (side === S) g.fillRect(px, py + s - band, s, band);
    if (side === W) g.fillRect(px, py, band, s);
    if (side === E) g.fillRect(px + s - band, py, band, s);
    g.fillStyle = th.bank;
    const lip = Math.max(2, s * 0.03);
    if (side === N) g.fillRect(px, py, s, lip);
    if (side === S) g.fillRect(px, py + s - lip, s, lip);
    if (side === W) g.fillRect(px, py, lip, s);
    if (side === E) g.fillRect(px + s - lip, py, lip, s);
  }
}

function drawBoulder(g, x, y, rx, ry, s) {
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.beginPath(); g.ellipse(x + s * SH.x * 1.4, y + s * SH.y * 1.4, rx, ry * 0.9, 0, 0, 7); g.fill();
  const grad = g.createRadialGradient(x - rx * 0.4, y - ry * 0.5, rx * 0.1, x, y, rx * 1.1);
  const rc = theme().rock;
  grad.addColorStop(0, rc[0]); grad.addColorStop(0.5, rc[1]); grad.addColorStop(1, rc[2]);
  g.fillStyle = grad;
  g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(60,65,70,.35)'; g.lineWidth = Math.max(1, s * 0.012);
  g.beginPath(); g.moveTo(x - rx * 0.2, y - ry * 0.1); g.lineTo(x + rx * 0.25, y + ry * 0.35); g.stroke();
  if (theme().snow && rx > s * 0.1) {
    g.fillStyle = 'rgba(250,252,255,.95)';
    g.beginPath(); g.ellipse(x - rx * 0.15, y - ry * 0.45, rx * 0.65, ry * 0.4, -0.2, 0, 7); g.fill();
  }
}

function drawRock(g, c, px, py, s) {
  const r = rng(c.seed + 0.5);
  drawBoulder(g, px + s * 0.42, py + s * 0.56, s * 0.3, s * 0.24, s);
  drawBoulder(g, px + s * 0.66, py + s * 0.4, s * 0.2, s * 0.16, s);
  for (let k = 0; k < 3; k++) {
    drawBoulder(g, px + s * (0.15 + r() * 0.7), py + s * (0.78 + r() * 0.12), s * 0.05, s * 0.04, s);
  }
}

function drawTreeBase(g, c, px, py, s) {
  const kind = theme().tree;
  if (kind === 'acacia') {          // wide flat shadow of the crown, and a thin trunk
    g.fillStyle = 'rgba(40,25,0,.22)';
    g.beginPath(); g.ellipse(px + s * 0.6, py + s * 0.6, s * 0.46, s * 0.26, 0.15, 0, 7); g.fill();
    g.strokeStyle = '#6b4a2a'; g.lineWidth = s * 0.05; g.lineCap = 'round';
    g.beginPath(); g.moveTo(px + s * 0.5, py + s * 0.82); g.quadraticCurveTo(px + s * 0.46, py + s * 0.6, px + s * 0.52, py + s * 0.45); g.stroke();
    return;
  }
  if (kind === 'cactus') {          // shadow of a standing cactus, thrown to the bottom-right
    g.save(); g.translate(px + s * 0.5, py + s * 0.8); g.rotate(-0.85);
    g.fillStyle = 'rgba(0,0,0,.2)';
    roundRectPath(g, -s * 0.07, -s * 0.02, s * 0.14, s * 0.6, s * 0.07); g.fill();
    g.restore();
    return;
  }
  if (kind === 'street') {          // street tree: a square iron grate in the paving, then the shadow
    g.fillStyle = '#4a4540';
    g.fillRect(px + s * 0.3, py + s * 0.3, s * 0.4, s * 0.4);
    g.strokeStyle = 'rgba(20,15,10,.6)'; g.lineWidth = Math.max(1, s * 0.01);
    g.strokeRect(px + s * 0.3, py + s * 0.3, s * 0.4, s * 0.4);
    g.fillStyle = 'rgba(30,25,50,.3)';
    g.beginPath(); g.ellipse(px + s * 0.62, py + s * 0.64, s * 0.36, s * 0.3, 0.3, 0, 7); g.fill();
    return;
  }
  if (kind === 'cone') {            // the volcano's shadow
    g.fillStyle = 'rgba(0,0,0,.3)';
    g.beginPath(); g.ellipse(px + s * 0.58, py + s * 0.6, s * 0.4, s * 0.36, 0, 0, 7); g.fill();
    return;
  }
  if (kind === 'dome') {            // shadow and the metal ring the dome stands on
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.beginPath(); g.ellipse(px + s * 0.56, py + s * 0.58, s * 0.36, s * 0.33, 0, 0, 7); g.fill();
    g.fillStyle = '#8d93a0';
    g.beginPath(); g.arc(px + s * 0.5, py + s * 0.5, s * 0.36, 0, 7); g.fill();
    g.fillStyle = '#c4c9d3';
    g.beginPath(); g.arc(px + s * 0.5, py + s * 0.5, s * 0.33, 0, 7); g.fill();
    return;
  }
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.beginPath(); g.ellipse(px + s * 0.6, py + s * 0.62, s * 0.38, s * 0.3, 0.3, 0, 7); g.fill();
  if (kind === 'spruce') return;    // the trunk is hidden under the branches
  const grad = g.createLinearGradient(px + s * 0.44, 0, px + s * 0.56, 0);
  grad.addColorStop(0, '#9b6b43'); grad.addColorStop(1, '#5a3a1f');
  g.fillStyle = grad;
  g.fillRect(px + s * 0.45, py + s * 0.45, s * 0.1, s * 0.3);
}

// Tree top is drawn above everything on the ground so it looks tall; it sways a little
function drawTreeTop(c, px, py) {
  const th = theme();
  if (th.tree === 'spruce') drawSpruce(ctx, c.seed, px, py, CS, th);
  else if (th.tree === 'acacia') drawAcacia(ctx, c.seed, px, py, CS, th);
  else if (th.tree === 'cactus') drawCactus(ctx, c.seed, px, py, CS);
  else if (th.tree === 'dome') drawDome(ctx, c.seed, px, py, CS);
  else if (th.tree === 'cone') drawCone(ctx, c.seed, px, py, CS);
  else drawCanopy(ctx, c.seed, px, py, CS, th, true);
}

// Spruce seen from above: three layers of branches with jagged edges, each a little higher
// (and so a little nearer the light), with snow on the lit side
function drawSpruce(g, seed, px, py, s, th) {
  const sx = Math.sin(time * 1.1 + seed * 20) * 0.01 * s;
  const cx = px + s * 0.5, cy = py + s * 0.47;
  [0.4, 0.29, 0.17].forEach((R, i) => {
    const x = cx + sx * (i + 1) - i * s * 0.025, y = cy - i * s * 0.035, n = 13, rot = seed * 7 + i;
    const rad = R * s;
    const shape = () => {
      g.beginPath();
      for (let k = 0; k < n * 2; k++) {
        const a = rot + k * Math.PI / n, rr = (k % 2 ? 0.8 : 1) * rad;
        g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      g.closePath();
    };
    g.fillStyle = 'rgba(0,0,0,.18)';
    g.save(); g.translate(s * 0.025, s * 0.035); shape(); g.fill(); g.restore();
    const gr = g.createRadialGradient(x - rad * 0.3, y - rad * 0.35, rad * 0.1, x, y, rad);
    gr.addColorStop(0, th.canopy[0]); gr.addColorStop(0.55, th.canopy[1]); gr.addColorStop(1, th.canopy[2]);
    shape(); g.fillStyle = gr; g.fill();
    if (th.snow) {
      g.save(); shape(); g.clip();
      g.fillStyle = 'rgba(250,252,255,.9)';
      g.beginPath(); g.ellipse(x - rad * 0.4, y - rad * 0.45, rad * 0.75, rad * 0.55, -0.6, 0, 7); g.fill();
      g.restore();
    }
  });
}

// Acacia: the flat, wide umbrella crown of the savanna, seen from above as a cluster of
// flattened leaf clouds
function drawAcacia(g, seed, px, py, s, th) {
  const r = rng(seed + 0.4), sw = Math.sin(time * 0.9 + seed * 20) * 0.01 * s;
  const cx = px + s * 0.5 + sw, cy = py + s * 0.38;
  const blobs = [[0, 0, 0.32, 0.13]];
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2 + r() * 0.4;
    blobs.push([Math.cos(a) * 0.32, Math.sin(a) * 0.1, 0.13 + r() * 0.04, 0.07 + r() * 0.02]);
  }
  // dark underside first, then the lit tops
  for (const [bx, by, rx, ry] of blobs) {
    g.fillStyle = th.canopy[2];
    g.beginPath(); g.ellipse(cx + bx * s + s * 0.015, cy + by * s + s * 0.025, rx * s, ry * s, 0, 0, 7); g.fill();
  }
  for (const [bx, by, rx, ry] of blobs) {
    const x = cx + bx * s, y = cy + by * s;
    const gr = g.createRadialGradient(x - rx * s * 0.4, y - ry * s * 0.5, s * 0.01, x, y, rx * s);
    gr.addColorStop(0, th.canopy[0]); gr.addColorStop(0.6, th.canopy[1]); gr.addColorStop(1, th.canopy[2]);
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(x, y, rx * s, ry * s, 0, 0, 7); g.fill();
  }
}

// Saguaro cactus standing up (seen a little from the side, like the station houses)
function drawCactus(g, seed, px, py, s) {
  const f = seed > 0.5 ? -1 : 1, cx = px + s * 0.5;
  const body = g.createLinearGradient(cx - s * 0.2, 0, cx + s * 0.2, 0);
  body.addColorStop(0, '#9be08a'); body.addColorStop(0.45, '#4ea44a'); body.addColorStop(1, '#2b6e2f');
  const limb = (x, y, w, h) => {
    roundRectPath(g, x, y, w, h, Math.min(w, h) / 2);
    g.fillStyle = body; g.fill();
    g.strokeStyle = 'rgba(20,60,20,.45)'; g.lineWidth = Math.max(1, s * 0.012); g.stroke();
  };
  // two arms: out from the body, then up (mirrored for half of the cacti)
  const arm = (side, y0, top, len) => {
    const x = side < 0 ? cx - len : cx;
    limb(x, y0, len, s * 0.09);
    limb(side < 0 ? cx - len : cx + len - s * 0.085, top, s * 0.085, y0 - top + s * 0.09);
  };
  arm(-f, py + s * 0.5, py + s * 0.3, s * 0.2);
  arm(f, py + s * 0.4, py + s * 0.22, s * 0.18);
  limb(cx - s * 0.08, py + s * 0.12, s * 0.16, s * 0.7);
  g.strokeStyle = 'rgba(20,60,20,.35)'; g.lineWidth = Math.max(1, s * 0.01);
  for (const dx of [-0.035, 0.035]) { g.beginPath(); g.moveTo(cx + dx * s, py + s * 0.18); g.lineTo(cx + dx * s, py + s * 0.78); g.stroke(); }
  g.fillStyle = 'rgba(255,255,230,.8)';
  for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(cx + (k % 2 ? 0.055 : -0.055) * s, py + s * (0.22 + k * 0.08), s * 0.008, 0, 7); g.fill(); }
  if (seed > 0.3) { // a flower on top
    g.fillStyle = seed > 0.65 ? '#ff6f91' : '#ffd166';
    g.beginPath(); g.arc(cx, py + s * 0.13, s * 0.035, 0, 7); g.fill();
  }
}

// Moon base: a glass dome with a small tree inside (or a radar dish that turns slowly);
// a light blinks beside it
// Vulkanen: a small volcano seen from above, a cone of dark rock with a glowing crater that
// puffs smoke now and then
function drawCone(g, seed, px, py, s) {
  const cx = px + s * 0.5, cy = py + s * 0.5, R = s * (0.37 + seed * 0.05);
  const cg = g.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
  cg.addColorStop(0, '#8f7b72'); cg.addColorStop(0.6, '#5c4b45'); cg.addColorStop(1, '#3a2d2a');
  g.fillStyle = cg;
  g.beginPath();
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2, q = R * (0.88 + 0.12 * hash(seed * 31 + k));
    k ? g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q) : g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q);
  }
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(30,20,18,.35)'; g.lineWidth = Math.max(1, s * 0.014);
  g.beginPath();
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2 + seed * 5;
    g.moveTo(cx + Math.cos(a) * R * 0.3, cy + Math.sin(a) * R * 0.3); g.lineTo(cx + Math.cos(a + 0.1) * R * 0.85, cy + Math.sin(a + 0.1) * R * 0.85);
  }
  g.stroke();
  const glow = 0.8 + 0.2 * Math.sin(time * 2.2 + seed * 20);
  const kg = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.27);
  kg.addColorStop(0, `rgba(255,245,180,${glow.toFixed(3)})`); kg.addColorStop(0.5, '#ff8a1c'); kg.addColorStop(1, '#a2260a');
  g.fillStyle = kg; g.beginPath(); g.arc(cx, cy, R * 0.25, 0, 7); g.fill();
  g.strokeStyle = '#2c211f'; g.lineWidth = Math.max(1, s * 0.02);
  g.beginPath(); g.arc(cx, cy, R * 0.26, 0, 7); g.stroke();
  const ph = (time * 0.45 + seed * 7) % 3;
  if (ph < 1.6) drawPuff(g, cx + ph * s * 0.15, cy - ph * s * 0.28, s * (0.07 + ph * 0.07), (1 - ph / 1.6) * 0.55, [110, 100, 100]);
}

function drawDome(g, seed, px, py, s) {
  const cx = px + s * 0.5, cy = py + s * 0.5;
  if (seed > 0.62) {
    g.save(); g.translate(cx, cy);
    g.fillStyle = '#6c7280'; g.fillRect(-s * 0.04, -s * 0.04, s * 0.08, s * 0.08);
    g.rotate(time * 0.4 + seed * 10);
    const dg = g.createRadialGradient(-s * 0.08, -s * 0.06, s * 0.02, 0, 0, s * 0.3);
    dg.addColorStop(0, '#ffffff'); dg.addColorStop(1, '#a9afbb');
    g.fillStyle = dg;
    g.beginPath(); g.ellipse(0, 0, s * 0.3, s * 0.2, 0, 0, 7); g.fill();
    g.strokeStyle = '#7d8492'; g.lineWidth = Math.max(1, s * 0.015); g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(s * 0.2, 0); g.stroke();
    g.fillStyle = '#5d6370'; g.beginPath(); g.arc(s * 0.2, 0, s * 0.03, 0, 7); g.fill();
    g.restore();
  } else {
    drawCanopy(g, seed, px + s * 0.2, py + s * 0.2, s * 0.6, THEMES.summer, true);
    const gl = g.createRadialGradient(cx - s * 0.12, cy - s * 0.14, s * 0.02, cx, cy, s * 0.33);
    gl.addColorStop(0, 'rgba(255,255,255,.75)'); gl.addColorStop(0.35, 'rgba(200,235,255,.3)'); gl.addColorStop(1, 'rgba(120,170,220,.45)');
    g.fillStyle = gl;
    g.beginPath(); g.arc(cx, cy, s * 0.33, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = Math.max(1, s * 0.012);
    g.beginPath(); g.arc(cx, cy, s * 0.33, 0, 7); g.moveTo(cx - s * 0.33, cy); g.lineTo(cx + s * 0.33, cy);
    g.moveTo(cx, cy - s * 0.33); g.lineTo(cx, cy + s * 0.33); g.stroke();
  }
  const on = (time + seed * 3) % 1.6 < 0.25;
  g.fillStyle = on ? '#ff5050' : '#7a2a2a';
  g.beginPath(); g.arc(cx + s * 0.26, cy - s * 0.26, s * 0.03, 0, 7); g.fill();
  if (on) { g.fillStyle = 'rgba(255,80,80,.3)'; g.beginPath(); g.arc(cx + s * 0.26, cy - s * 0.26, s * 0.08, 0, 7); g.fill(); }
}

// Tree canopy on any canvas
function drawCanopy(g, seed, px, py, s, th, sway = false) {
  const r = rng(seed + 0.9);
  const blobs = [[0.5, 0.4, 0.3], [0.36 + r() * 0.06, 0.48, 0.18], [0.62, 0.32 + r() * 0.06, 0.18]];
  blobs.forEach(([bx, by, br], i) => {
    if (sway) {
      bx += Math.sin(time * 1.2 + seed * 20 + i * 0.8) * 0.018;
      by += Math.sin(time * 0.9 + seed * 13 + i) * 0.008;
    }
    const x = px + bx * s, y = py + by * s, rad = br * s;
    const grad = g.createRadialGradient(x - rad * 0.4, y - rad * 0.45, rad * 0.1, x, y, rad);
    grad.addColorStop(0, th.canopy[0]); grad.addColorStop(0.55, th.canopy[1]); grad.addColorStop(1, th.canopy[2]);
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    if (th.snow) {
      g.fillStyle = 'rgba(250,252,255,.92)';
      g.beginPath(); g.ellipse(x - rad * 0.2, y - rad * 0.35, rad * 0.6, rad * 0.38, -0.3, 0, 7); g.fill();
    }
  });
}

// ----- Animated water surface -----
function drawWaterShine() {
  const s = CS;
  if (theme().chasm) { drawChasmGlow(); return; }
  if (theme().lava) { drawLavaFlow(); return; }
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = Math.max(1.5, s * 0.02); ctx.lineCap = 'round';
  for (const c of cells) {
    if (c.terrain !== 'water') continue;
    const px = c.x * s, py = c.y * s;
    for (let k = 0; k < 3; k++) {
      const wy = py + s * (0.28 + k * 0.24);
      const off = Math.sin(time * 1.6 + k * 2 + c.x + c.y) * s * 0.12;
      const x0 = px + s * (0.18 + (k % 2) * 0.3) + off;
      ctx.beginPath();
      ctx.moveTo(x0, wy);
      ctx.quadraticCurveTo(x0 + s * 0.1, wy - s * 0.05, x0 + s * 0.2, wy);
      ctx.stroke();
    }
    // a ripple ring now and then, as if a fish came up
    const ph = (time * 0.5 + hash(c.seed * 13) * 7) % 3.5;
    if (ph < 1.6) {
      const rx = px + s * (0.25 + hash(c.seed * 5) * 0.5), ry = py + s * (0.25 + hash(c.seed * 7) * 0.5);
      const rad = s * (0.03 + ph * 0.1);
      ctx.save();
      ctx.lineWidth = Math.max(1, s * 0.012);
      ctx.strokeStyle = `rgba(255,255,255,${0.55 * (1 - ph / 1.6)})`;
      ctx.beginPath(); ctx.ellipse(rx, ry, rad, rad * 0.65, 0, 0, 7); ctx.stroke();
      if (ph > 0.4) { ctx.beginPath(); ctx.ellipse(rx, ry, rad * 0.55, rad * 0.36, 0, 0, 7); ctx.stroke(); }
      ctx.restore();
    }
  }
  ctx.restore();
}

// Vulkanen: bright streaks drift slowly over the lava and bubbles swell and pop
function drawLavaFlow() {
  const s = CS;
  ctx.save();
  ctx.lineCap = 'round';
  for (const c of cells) {
    if (c.terrain !== 'water') continue;
    const px = c.x * s, py = c.y * s;
    ctx.strokeStyle = 'rgba(255,240,160,.5)'; ctx.lineWidth = Math.max(1.5, s * 0.025);
    for (let k = 0; k < 3; k++) {
      const wy = py + s * (0.25 + k * 0.25);
      const off = Math.sin(time * 0.7 + k * 2 + c.x * 1.3 + c.y) * s * 0.1;
      const x0 = px + s * (0.15 + (k % 2) * 0.35) + off;
      ctx.beginPath(); ctx.moveTo(x0, wy); ctx.quadraticCurveTo(x0 + s * 0.12, wy - s * 0.04, x0 + s * 0.24, wy); ctx.stroke();
    }
    const ph = (time * 0.6 + hash(c.seed * 13) * 7) % 3;
    const bx = px + s * (0.25 + hash(c.seed * 5) * 0.5), by = py + s * (0.25 + hash(c.seed * 7) * 0.5);
    if (ph < 1.2) {           // swelling bubble
      const r = s * (0.02 + ph * 0.06);
      const bg = ctx.createRadialGradient(bx - r * 0.3, by - r * 0.3, r * 0.1, bx, by, r);
      bg.addColorStop(0, 'rgba(255,250,200,.9)'); bg.addColorStop(1, 'rgba(255,120,20,.7)');
      ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(bx, by, r, 0, 7); ctx.fill();
    } else if (ph < 1.6) {    // pop: a ring that fades
      const u = (ph - 1.2) / 0.4;
      ctx.strokeStyle = `rgba(255,230,140,${(0.8 * (1 - u)).toFixed(3)})`; ctx.lineWidth = Math.max(1, s * 0.015);
      ctx.beginPath(); ctx.arc(bx, by, s * (0.09 + u * 0.08), 0, 7); ctx.stroke();
    }
  }
  ctx.restore();
}

// Månen: the crystals down in the crevasses twinkle
function drawChasmGlow() {
  const s = CS;
  for (const c of cells) {
    if (c.terrain !== 'water') continue;
    for (let k = 0; k < 4; k++) {
      const h = hash(c.seed * 17 + k), a = 0.5 + 0.5 * Math.sin(time * (1.5 + h * 2) + h * 40);
      const x = c.x * s + s * (0.15 + hash(c.seed * 5 + k) * 0.7), y = c.y * s + s * (0.15 + hash(c.seed * 7 + k) * 0.7);
      ctx.fillStyle = `rgba(230,220,255,${(0.8 * a * a).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, s * 0.012 * (1 + a), 0, 7); ctx.fill();
    }
  }
}

// ----- Stations -----
// The track runs between two platforms: the station house stands on the back one (north of an
// E-W track, east of a N-S track), people wait on the front one under a lamp and the flag.
// Start: red roof, green flag. Goal: blue roof, chequered flag and bunting; the people there
// cheer and wave when the train arrives.
function drawStation(c, px, py) {
  const s = CS;
  const isStart = c.station === 'start';
  const no = c.trainNo || 0, td = trainDefs[no] || { dir: E, side: W, deliver: 0 };
  const dir = isStart ? td.dir : td.side;
  blitTrack([[dir, opp(dir)]], 'fixed', px, py);
  const horiz = dir % 2 === 1;
  // the train that arrives here: the goal's own train, or (when trains swap stations) the other one
  const inNo = isStart ? c.goalFor : no;
  const tr = run && run.trains && inNo !== undefined && run.trains[inNo];
  const arrived = tr && tr.arrived && run.result !== 'crash' && tr.dist >= tr.total - 0.35;
  // With two trains both stations of a train have its colour
  const look = multi() ? TRAIN_LOOKS[no] : null;
  // local frame (track along x, house at negative y) -> canvas position
  const cx = px + s / 2, cy = py + s / 2;
  const at = (lx, ly) => (horiz ? [cx + lx * s, cy + ly * s] : [cx - ly * s, cy + lx * s]);
  ctx.save();
  ctx.translate(cx, cy);
  if (!horiz) ctx.rotate(Math.PI / 2);
  ctx.scale(s, s);
  drawPlatform(ctx, horiz, look ? look.roof : isStart ? ROOF_START : ROOF_GOAL);
  ctx.restore();

  const badge = !isStart && td.deliver;
  const crowd = isStart ? [[-0.34, 0.37], [-0.2, 0.43]] :
    badge ? [[0.13, 0.37], [0.26, 0.43]] : [[-0.38, 0.36], [-0.25, 0.43], [-0.12, 0.36]];
  crowd.forEach(([qx, qy], i) => drawPerson(...at(qx, qy), (c.x * 7 + c.y * 3 + i * 2) % 5, arrived, i));
  if (badge) drawCrateBadge(...at(-0.33, 0.37), s, td.deliver);
  // Lamp post and flag pole (upright on the screen), with bunting between them at the goal
  const [lx, lb] = at(0, 0.45), lt = lb - s * 0.2;
  const [fx, base] = at(0.42, 0.44), fy = base - s * 0.24;
  const fdir = horiz ? -1 : 1, flutter = arrived ? 1 : 0.4;
  for (const [x, b, t] of [[lx, lb, lt], [fx, base, fy]]) {
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 2, b + 2); ctx.lineTo(x + (b - t) * 0.45, b - (b - t) * 0.5); ctx.stroke();
    ctx.strokeStyle = '#444';
    ctx.beginPath(); ctx.moveTo(x, t); ctx.lineTo(x, b); ctx.stroke();
  }
  const glow = ctx.createRadialGradient(lx, lt, 0, lx, lt, s * 0.07);
  glow.addColorStop(0, 'rgba(255,245,180,.9)'); glow.addColorStop(1, 'rgba(255,245,180,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(lx, lt, s * 0.07, 0, 7); ctx.fill();
  ctx.fillStyle = '#2c3e50'; ctx.fillRect(lx - s * 0.025, lt - s * 0.03, s * 0.05, s * 0.05);
  ctx.fillStyle = '#fff7c2'; ctx.fillRect(lx - s * 0.015, lt - s * 0.02, s * 0.03, s * 0.03);
  if (!isStart || c.goalFor !== undefined) drawBunting(lx, lt, fx, fy + s * 0.02, flutter);
  ctx.fillStyle = '#f1c40f'; ctx.beginPath(); ctx.arc(fx, fy, Math.max(1.5, s * 0.015), 0, 7); ctx.fill();
  if (isStart) {
    const wv = Math.sin(time * 5) * s * 0.02;
    ctx.fillStyle = '#27ae60';
    ctx.beginPath(); ctx.moveTo(fx, fy);
    ctx.quadraticCurveTo(fx + fdir * s * 0.1, fy + s * 0.03 + wv, fx + fdir * s * 0.2, fy + s * 0.07 + wv);
    ctx.quadraticCurveTo(fx + fdir * s * 0.1, fy + s * 0.11 - wv, fx, fy + s * 0.14); ctx.fill();
  } else {
    const q = s * 0.06;
    for (let i = 0; i < 3; i++) {
      const wv = Math.sin(time * (arrived ? 9 : 5) - i * 1.2) * q * 0.25 * flutter * (i + 1);
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? '#fff' : '#222';
        ctx.fillRect(fdir > 0 ? fx + q * i : fx - q * (i + 1), fy + q * j + wv, q + 0.5, q + 0.5);
      }
    }
  }
}

// Arrows showing the direction in/out of a station. Drawn after all track, since an arrow
// can stick out over the next cell.
function drawStationArrows(c) {
  const s = CS;
  const isStart = c.station === 'start';
  const no = c.trainNo || 0, td = trainDefs[no] || { dir: E, side: W, deliver: 0 };
  const dir = isStart ? td.dir : td.side;
  const look = multi() ? TRAIN_LOOKS[no] : null;
  const e = edgePoint(c.x, c.y, dir);
  const ang = isStart ? Math.atan2(DY[td.dir], DX[td.dir]) : Math.atan2(-DY[td.side], -DX[td.side]);
  // a station two trains share gets both arrows side by side: out for its own train, in for the other
  const shared = isStart && c.goalFor !== undefined, sx = -Math.sin(ang) * s * 0.17, sy = Math.cos(ang) * s * 0.17;
  const ax = e.x * s - Math.cos(ang) * s * (isStart ? 0.12 : -0.12) - (shared ? sx : 0);
  const ay = e.y * s - Math.sin(ang) * s * (isStart ? 0.12 : -0.12) - (shared ? sy : 0);
  drawArrow(ax, ay, ang, look ? look.arrow : isStart ? '#27ae60' : '#e74c3c', '#fff', 1 + Math.sin(time * 4) * 0.12);
  if (shared) {
    const a2 = ang + Math.PI;
    drawArrow(e.x * s + Math.cos(ang) * s * 0.08 + sx, e.y * s + Math.sin(ang) * s * 0.08 + sy, a2, TRAIN_LOOKS[c.goalFor].arrow, '#fff', 1 + Math.sin(time * 4 + 1.5) * 0.12);
  }
}

// Platforms and station house in the station's local frame (track along x), in cell units
const ROOF_START = ['#f08a7a', '#c0392b', '#8e2a1f'], ROOF_GOAL = ['#8cc7ee', '#2e86c1', '#1b4f72'];
function drawPlatform(g, horiz, rc) {
  const sh = horiz ? [0.04, 0.06] : [0.06, -0.04];   // world shadow direction in this frame
  const E0 = 0.235;                                   // platform edges, measured from the track
  // the platform on the light side throws a little shadow onto the track
  g.fillStyle = 'rgba(0,0,0,.22)';
  if (sh[1] > 0) g.fillRect(-0.5, -E0, 1, sh[1]); else g.fillRect(-0.5, E0 + sh[1], 1, -sh[1]);
  for (const side of [-1, 1]) {
    const yIn = side * E0, yOut = side * 0.5;
    const top = g.createLinearGradient(0, yOut, 0, yIn);
    top.addColorStop(0, '#d6d0c4'); top.addColorStop(1, '#ebe6dc');
    g.fillStyle = top; g.fillRect(-0.5, Math.min(yIn, yOut), 1, 0.5 - E0);
    g.strokeStyle = 'rgba(120,110,95,.25)'; g.lineWidth = 0.008;
    g.beginPath();
    for (let k = 1; k < 8; k++) { g.moveTo(-0.5 + k / 8, yOut); g.lineTo(-0.5 + k / 8, side * 0.3); }
    g.moveTo(-0.5, side * 0.39); g.lineTo(0.5, side * 0.39);
    g.stroke();
    g.fillStyle = '#857e72'; g.fillRect(-0.5, side > 0 ? E0 : -E0 - 0.028, 1, 0.028);      // edge
    g.fillStyle = '#f5c542'; g.fillRect(-0.5, side > 0 ? E0 + 0.034 : -E0 - 0.048, 1, 0.014); // safety line
  }

  // station house: shadow, front wall with door and windows, hip roof with a chimney
  const x0 = -0.44, x1 = 0.3, y0 = -0.5, y1 = -0.32, ridge = (y0 + y1) / 2, hip = 0.09;
  g.fillStyle = 'rgba(0,0,0,.3)';
  g.fillRect(x0 + sh[0] * 1.3, y0 + sh[1] * 1.3, x1 - x0, y1 - y0 + 0.03);
  g.fillStyle = '#f3e3bd'; g.fillRect(x0 + 0.02, y1 - 0.01, x1 - x0 - 0.04, 0.042);
  g.fillStyle = '#7b4a24'; g.fillRect(-0.1, y1 - 0.004, 0.06, 0.036);
  g.fillStyle = '#9fd3f0';
  for (const wx of [-0.37, -0.29, -0.21, 0.02, 0.1, 0.18]) g.fillRect(wx, y1 + 0.004, 0.04, 0.02);
  // the roof side facing the light (top-left on the screen) is lighter
  const back = horiz ? rc[0] : rc[2], front = horiz ? rc[2] : rc[0];
  const poly = (pts, col) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = col; g.fill(); };
  const rA = x0 + hip, rB = x1 - hip;
  poly([[x0, y0], [x1, y0], [rB, ridge], [rA, ridge]], back);
  poly([[rA, ridge], [rB, ridge], [x1, y1], [x0, y1]], front);
  poly([[x0, y0], [rA, ridge], [x0, y1]], rc[0]);
  poly([[x1, y0], [rB, ridge], [x1, y1]], rc[2]);
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.008;
  g.beginPath();
  for (const f of [0.33, 0.66]) {
    const ya = y0 + (ridge - y0) * f, yb = ridge + (y1 - ridge) * f;
    g.moveTo(x0 + hip * f, ya); g.lineTo(x1 - hip * f, ya);
    g.moveTo(x0 + hip * (1 - f), yb); g.lineTo(x1 - hip * (1 - f), yb);
  }
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 0.014;
  g.beginPath(); g.moveTo(rA, ridge); g.lineTo(rB, ridge); g.stroke();
  g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(0.12 + sh[0] * 0.6, -0.48 + sh[1] * 0.6, 0.05, 0.05);
  g.fillStyle = '#8d5a3b'; g.fillRect(0.12, -0.48, 0.05, 0.05);
  g.fillStyle = '#3b2a20'; g.fillRect(0.13, -0.47, 0.03, 0.03);
  // bench on the front platform
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0.1 + sh[0] * 0.5, 0.44 + sh[1] * 0.5, 0.16, 0.04);
  g.fillStyle = '#9c6b3c'; g.fillRect(0.1, 0.44, 0.16, 0.04);
  g.fillStyle = 'rgba(255,225,180,.5)'; g.fillRect(0.1, 0.44, 0.16, 0.012);
}

// A person seen from above; waving and hopping when `cheer` is on
const SHIRTS = ['#e74c3c', '#3498db', '#f1c40f', '#9b59b6', '#2ecc71'];
const HAIR = ['#4a2c17', '#e0b050', '#222222', '#a0522d', '#5d4037'];
function drawPerson(x, y, k, cheer, i) {
  const s = CS;
  const hop = cheer ? Math.abs(Math.sin(time * 7 + i * 1.7)) * s * 0.04 : 0;
  ctx.fillStyle = 'rgba(0,0,0,.25)';
  ctx.beginPath(); ctx.ellipse(x + s * 0.02, y + s * 0.03, s * 0.05 - hop * 0.3, s * 0.03, 0, 0, 7); ctx.fill();
  y -= hop;
  if (cheer) {
    // both arms up, hands waving
    ctx.strokeStyle = SHIRTS[k]; ctx.lineWidth = Math.max(2, s * 0.022); ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const hx = x + side * s * 0.07 + Math.sin(time * 12 + i + side) * s * 0.02, hy = y - s * 0.08;
      ctx.beginPath(); ctx.moveTo(x + side * s * 0.04, y); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = '#f5cba7'; ctx.beginPath(); ctx.arc(hx, hy, s * 0.016, 0, 7); ctx.fill();
    }
  }
  ctx.fillStyle = SHIRTS[k];
  ctx.beginPath(); ctx.ellipse(x, y, s * 0.055, s * 0.033, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#f5cba7';
  ctx.beginPath(); ctx.arc(x, y + s * 0.004, s * 0.03, 0, 7); ctx.fill();
  ctx.fillStyle = HAIR[(k + i) % HAIR.length];
  ctx.beginPath(); ctx.arc(x, y - s * 0.006, s * 0.026, 0, 7); ctx.fill();
}

// A string of little flags between (x0, y0) and (x1, y1), swinging in the wind
function drawBunting(x0, y0, x1, y1, flutter) {
  const s = CS, sag = s * 0.06;
  const pt = (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(Math.PI * t) * sag];
  ctx.strokeStyle = 'rgba(60,60,60,.8)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = 0; k <= 10; k++) { const [x, y] = pt(k / 10); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  ctx.stroke();
  const cols = ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6'];
  for (let k = 0; k < 5; k++) {
    const [x, y] = pt((k + 0.5) / 5.2 + 0.03);
    const sw = Math.sin(time * 6 + k) * 0.35 * flutter;
    ctx.save(); ctx.translate(x, y); ctx.rotate(sw);
    ctx.fillStyle = cols[k];
    ctx.beginPath(); ctx.moveTo(-s * 0.025, 0); ctx.lineTo(s * 0.025, 0); ctx.lineTo(0, s * 0.06); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

// A wooden crate seen from above, centred at (x, y)
function drawCrate(g, x, y, size) {
  const h = size / 2;
  g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - h + size * 0.1, y - h + size * 0.14, size, size);
  g.fillStyle = '#c8893f'; g.fillRect(x - h, y - h, size, size);
  g.fillStyle = '#e2a95d'; g.fillRect(x - h, y - h, size, size * 0.18);
  g.strokeStyle = '#6e4318'; g.lineWidth = Math.max(1, size * 0.1);
  g.strokeRect(x - h, y - h, size, size);
  g.beginPath(); g.moveTo(x - h, y - h); g.lineTo(x + h, y + h); g.stroke();
}

// Crate with a number: how many crates the goal wants
function drawCrateBadge(x, y, s, n) {
  drawCrate(ctx, x, y, s * 0.22);
  ctx.font = `bold ${Math.round(s * 0.2)}px "Trebuchet MS", sans-serif`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.strokeText('×' + n, x + s * 0.13, y + s * 0.01);
  ctx.fillStyle = '#6e4318'; ctx.fillText('×' + n, x + s * 0.13, y + s * 0.01);
}

// ----- Load / unload stations -----
function drawCargo(c, px, py) {
  const cg = cargoAt.get(c.y * cols + c.x);
  const s = CS;
  const dir = cg.ns ? N : E;
  blitTrack([[dir, opp(dir)]], 'fixed', px, py);
  // Loading dock along one side of the track (north for E-W, east for N-S)
  ctx.save();
  ctx.translate(px + s / 2, py + s / 2);
  if (cg.ns) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-s * 0.46 + s * 0.03, -s * 0.5 + s * 0.05, s * 0.92, s * 0.19);
  ctx.fillStyle = '#7a5a33'; ctx.fillRect(-s * 0.46, -s * 0.33, s * 0.92, s * 0.04);
  ctx.fillStyle = '#b8935c'; ctx.fillRect(-s * 0.46, -s * 0.5, s * 0.92, s * 0.17);
  ctx.strokeStyle = 'rgba(90,60,25,.5)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = 1; k < 6; k++) { ctx.moveTo(-s * 0.46 + k * s * 0.153, -s * 0.5); ctx.lineTo(-s * 0.46 + k * s * 0.153, -s * 0.33); }
  ctx.stroke();
  // Crates waiting on a load dock; an empty pallet on an unload dock
  if (cg.delta > 0) { drawCrate(ctx, -s * 0.3, -s * 0.415, s * 0.13); drawCrate(ctx, -s * 0.14, -s * 0.415, s * 0.13); }
  else { ctx.fillStyle = '#8d6e63'; ctx.fillRect(-s * 0.37, -s * 0.47, s * 0.26, s * 0.11); }
  ctx.restore();
  // Sign: green +1 (load) or orange −1 (unload), always upright
  const x = px + s * (cg.ns ? 0.16 : 0.8), y = py + s * (cg.ns ? 0.84 : 0.2), r = s * 0.15;
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.arc(x + r * 0.2, y + r * 0.28, r, 0, 7); ctx.fill();
  ctx.fillStyle = cg.delta > 0 ? '#27ae60' : '#e67e22';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, s * 0.025); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.round(r * 1.1)}px "Trebuchet MS", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(cg.delta > 0 ? '+1' : '−1', x, y + r * 0.06);
}

// ----- Stops -----
// Track with a platform on one side (north for E-W, east for N-S), the stop's number on a sign
// (a green tick once the red train has made the stop) and wagons parked on the other side.
function drawStop(c, px, py) {
  const idx = c.y * cols + c.x, st = stopAt.get(idx);
  const s = CS, dir = st.ns ? N : E;
  blitTrack([[dir, opp(dir)]], 'fixed', px, py);
  ctx.save();
  ctx.translate(px + s / 2, py + s / 2);
  if (st.ns) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-s * 0.46 + s * 0.03, -s * 0.5 + s * 0.05, s * 0.92, s * 0.19);
  ctx.fillStyle = '#9a958c'; ctx.fillRect(-s * 0.46, -s * 0.33, s * 0.92, s * 0.04);
  ctx.fillStyle = '#d5d0c6'; ctx.fillRect(-s * 0.46, -s * 0.5, s * 0.92, s * 0.17);
  ctx.fillStyle = '#f1c40f'; ctx.fillRect(-s * 0.46, -s * 0.36, s * 0.92, s * 0.025);
  ctx.restore();
  // Parked wagons: waiting to be picked up, or left here by the train
  const ev = run && run.trains[0] ? (run.trains[0].wev || []).find((e) => e.idx === idx) : null;
  const served = !!ev && run.t >= ev.t;
  let parked = [];
  if (st.pick && !served) parked = Array(st.pick).fill(WAGON_PAL[PARKED_PAL]);
  if (served && ev.wagons < ev.before && run.t >= ev.t + COUPLE_T) parked = wagonColours(0, run.t).left.get(idx) || [];
  // A stop where wagons are to be left: dashed parking spaces until they stand there
  if (st.drop && !served) {
    for (let j = 0; j < st.drop; j++) {
      const q = parkedPose(idx, j, st.drop);
      ctx.save();
      ctx.translate(q.x * s, q.y * s); ctx.rotate(q.ang);
      const lw = s * 0.62 * q.scale, wd = s * 0.38 * q.scale;
      ctx.setLineDash([s * 0.05, s * 0.035]);
      ctx.lineWidth = Math.max(1.5, s * 0.025); ctx.strokeStyle = '#ca6f1e'; ctx.fillStyle = 'rgba(255,255,255,.35)';
      roundRectPath(ctx, -lw / 2, -wd / 2, lw, wd, s * 0.05); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }
  parked.forEach((pal, j) => { const q = parkedPose(idx, j, parked.length); drawCarAt(ctx, q.x * s, q.y * s, q.ang, s * q.scale, 'wagon', pal, false, null); });
  // Sign on the platform: the stop's number, a tick when done
  const x = px + s * (st.ns ? 0.84 : 0.8), y = py + s * (st.ns ? 0.8 : 0.16), r = s * 0.15;
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.arc(x + r * 0.2, y + r * 0.28, r, 0, 7); ctx.fill();
  ctx.fillStyle = served ? '#27ae60' : '#2471a3';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, s * 0.025); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.round(r * 1.3)}px "Trebuchet MS", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(served ? '✓' : String(st.n + 1), x, y + r * 0.08);
}

// ----- Gates and levers -----
// Gate: a red-and-white barrier across the track between two posts in the pair's colour.
// It swings open (to lie along the track) when the train has passed the lever.
function drawGate(c, px, py) {
  const g = gateAt.get(c.y * cols + c.x);
  const s = CS, dir = g.ns ? N : E;
  blitTrack([[dir, opp(dir)]], 'fixed', px, py);
  const t = gateOpening(g.k);
  ctx.save();
  ctx.translate(px + s / 2, py + s / 2);
  if (g.ns) ctx.rotate(Math.PI / 2);
  // track runs along local x; posts sit on both sides (local y = -0.4 and +0.4)
  const post = (y) => {
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.arc(s * 0.03, y + s * 0.04, s * 0.075, 0, 7); ctx.fill();
    ctx.fillStyle = g.color; ctx.beginPath(); ctx.arc(0, y, s * 0.075, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke();
  };
  // the barrier pivots at the top post: across the track when closed, along it when open
  const ang = Math.PI / 2 * (1 - t);
  const len = s * 0.8;
  ctx.save();
  ctx.translate(0, -s * 0.4);
  ctx.rotate(ang);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(s * 0.02, -s * 0.035 + s * 0.04, len, s * 0.07);
  for (let k = 0; k < 6; k++) {
    ctx.fillStyle = k % 2 ? '#ffffff' : '#e74c3c';
    ctx.fillRect(k * len / 6, -s * 0.035, len / 6 + 0.5, s * 0.07);
  }
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.strokeRect(0, -s * 0.035, len, s * 0.07);
  ctx.restore();
  post(-s * 0.4); post(s * 0.4);
  ctx.restore();
}

// Lever: a box beside the track in the pair's colour; the handle flips when the train passes.
function drawLever(c, px, py) {
  const g = leverAt.get(c.y * cols + c.x);
  const s = CS, dir = g.ns ? N : E;
  blitTrack([[dir, opp(dir)]], 'fixed', px, py);
  const pulled = g.sk !== undefined ? switchState(g.sk) === 1 : gateOpening(g.k) > 0;
  ctx.save();
  ctx.translate(px + s / 2, py + s / 2);
  if (g.ns) ctx.rotate(Math.PI / 2);
  const bx = 0, by = -s * 0.38, bw = s * 0.3, bh = s * 0.16;
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(bx - bw / 2 + s * 0.03, by - bh / 2 + s * 0.04, bw, bh);
  ctx.fillStyle = g.color; ctx.fillRect(bx - bw / 2, by - bh / 2, bw, bh);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, s * 0.02); ctx.strokeRect(bx - bw / 2, by - bh / 2, bw, bh);
  // handle with a knob, tilted one way before and the other way after the train has passed
  const tilt = pulled ? 0.7 : -0.7;
  ctx.strokeStyle = '#333'; ctx.lineWidth = Math.max(2, s * 0.035); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.sin(tilt) * s * 0.17, by - Math.cos(tilt) * s * 0.17 * 0.6); ctx.stroke();
  ctx.fillStyle = pulled ? '#2ecc71' : '#e74c3c';
  ctx.beginPath(); ctx.arc(bx + Math.sin(tilt) * s * 0.17, by - Math.cos(tilt) * s * 0.17 * 0.6, s * 0.05, 0, 7); ctx.fill();
  ctx.restore();
}

// ----- Collapsed bridge: planks floating (wood) or girders sticking up (steel) -----
function drawDebris(px, py, type) {
  const s = CS;
  for (let k = 0; k < 3; k++) {
    const t = run ? run.endT : 0;
    ctx.save();
    ctx.translate(px + s * (0.3 + k * 0.2), py + s * (0.35 + (k % 2) * 0.3) + Math.sin(time * 2 + k) * s * 0.02);
    ctx.rotate(0.5 + k * 1.1 + t * 0.2);
    ctx.fillStyle = type === 'steelBridge' ? '#1f4e79' : '#7d5530';
    ctx.fillRect(-s * 0.16, -s * 0.035, s * 0.32, s * 0.07);
    ctx.fillStyle = type === 'steelBridge' ? 'rgba(190,225,255,.55)' : 'rgba(255,220,170,.3)';
    ctx.fillRect(-s * 0.16, -s * 0.035, s * 0.32, s * 0.02);
    ctx.restore();
  }
}

// ----- Weight badge above the locomotive: a weight with the train's weight on it -----
function drawWeightBadge() {
  if (showWeight) for (const p of badgePoses) if (!p.hidden) drawWeightBadgeAt(p);
}
// ----- Water: a drop above the locomotive with the cells it can still drive -----
const waterPulse = [];
function waterNow(i) {
  const td = trainDefs[i];
  if (!run || !run.trains || !run.trains[i].wlog) return td.water;
  let w = td.water;
  for (const ev of run.trains[i].wlog) { if (run.t >= ev.t + 0.5) w = ev.w; else break; }
  return w;
}
function drawWaterBadges() {
  for (const p of badgePoses) {
    const td = trainDefs[p.i];
    if (!td || !td.water || p.hidden) continue;
    const s = CS, w = waterNow(p.i);
    const pop = 1 + Math.max(0, 0.35 - (time - (waterPulse[p.i] || -9))) * 1.6;
    const x = Math.min(cols * s - s * 0.22, Math.max(s * 0.22, p.x * s + (showWeight ? s * 0.42 : 0)));
    const y = Math.max(s * 0.3, p.y * s - s * 0.52);
    ctx.save();
    ctx.translate(x, y); ctx.scale(pop, pop);
    const r = s * 0.15;
    const drop = (dx, dy) => {
      ctx.beginPath();
      ctx.moveTo(dx, dy - r * 1.75);
      ctx.bezierCurveTo(dx + r * 0.45, dy - r * 1.05, dx + r, dy - r * 0.55, dx + r, dy);
      ctx.arc(dx, dy, r, 0, Math.PI);
      ctx.bezierCurveTo(dx - r, dy - r * 0.55, dx - r * 0.45, dy - r * 1.05, dx, dy - r * 1.75);
      ctx.closePath();
    };
    ctx.fillStyle = 'rgba(0,0,0,.3)'; drop(3, 4 + r * 0.4); ctx.fill();
    const low = w <= 2;
    const grad = ctx.createLinearGradient(0, -r * 1.5, 0, r);
    grad.addColorStop(0, low ? '#f5b7b1' : '#85c1e9'); grad.addColorStop(1, low ? '#c0392b' : '#1f6fb2');
    ctx.fillStyle = grad; drop(0, r * 0.4); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, s * 0.025); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(s * 0.17)}px "Trebuchet MS", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(w), 0, r * 0.3);
    ctx.restore();
  }
}

// A water tower seen from above: four legs, a round wooden tank with iron bands, a flat
// conical lid with a hatch, and the spout. Drawn over the train, like the trees.
function drawWaterTower(c, px, py) {
  const s = CS, cx = px + s / 2, cy = py + s / 2;
  ctx.save();
  // shadow to the bottom-right
  ctx.fillStyle = 'rgba(0,0,0,.25)';
  ctx.beginPath(); ctx.ellipse(cx + s * 0.12, cy + s * 0.14, s * 0.36, s * 0.3, 0, 0, 7); ctx.fill();
  // legs (dark posts at the corners, peeking out under the tank)
  ctx.fillStyle = '#4a3520';
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ctx.fillRect(cx + dx * s * 0.3 - s * 0.04, cy + dy * s * 0.3 - s * 0.04, s * 0.08, s * 0.08);
  // tank: wooden staves
  const R = s * 0.33;
  const wood = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.2, cx, cy, R);
  wood.addColorStop(0, '#c98b4e'); wood.addColorStop(1, '#7a4a22');
  ctx.fillStyle = wood; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(60,35,15,.45)'; ctx.lineWidth = 1;
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.78, cy + Math.sin(a) * R * 0.78); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
  }
  // iron band round the rim
  ctx.strokeStyle = '#3d3d3d'; ctx.lineWidth = Math.max(2, s * 0.03);
  ctx.beginPath(); ctx.arc(cx, cy, R - s * 0.015, 0, 7); ctx.stroke();
  // lid: a low cone, lighter at the top-left
  const lid = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, 0, cx, cy, R * 0.78);
  lid.addColorStop(0, '#8fa3ad'); lid.addColorStop(1, '#4d5f69');
  ctx.fillStyle = lid; ctx.beginPath(); ctx.arc(cx, cy, R * 0.76, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1;
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * Math.PI * 2 + 0.2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R * 0.76, cy + Math.sin(a) * R * 0.76); ctx.stroke();
  }
  // spout: a pipe sticking out to the right with a drip
  ctx.strokeStyle = '#2c3e50'; ctx.lineWidth = Math.max(3, s * 0.06); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx + R * 0.7, cy + R * 0.2); ctx.lineTo(cx + R * 1.3, cy + R * 0.2); ctx.stroke();
  // a blue drop on the lid: this is where the water is
  const r = s * 0.07, dy = cy + r * 0.3;
  ctx.fillStyle = '#3498db'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, s * 0.02);
  ctx.beginPath();
  ctx.moveTo(cx, dy - r * 1.75);
  ctx.bezierCurveTo(cx + r * 0.45, dy - r * 1.05, cx + r, dy - r * 0.55, cx + r, dy);
  ctx.arc(cx, dy, r, 0, Math.PI);
  ctx.bezierCurveTo(cx - r, dy - r * 0.55, cx - r * 0.45, dy - r * 1.05, cx, dy - r * 1.75);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawWeightBadgeAt(badgePose) {
  const s = CS;
  const pop = 1 + Math.max(0, 0.35 - (time - badgePulse)) * 1.6;
  const x = Math.min(cols * s - s * 0.22, Math.max(s * 0.22, badgePose.x * s));
  const y = Math.max(s * 0.24, badgePose.y * s - s * 0.5);
  ctx.save();
  ctx.translate(x, y); ctx.scale(pop, pop);
  const tw = s * 0.2, bw = s * 0.32, h = s * 0.26;
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.moveTo(-tw / 2 + 3, -h / 2 + 4); ctx.lineTo(tw / 2 + 3, -h / 2 + 4); ctx.lineTo(bw / 2 + 3, h / 2 + 4); ctx.lineTo(-bw / 2 + 3, h / 2 + 4); ctx.fill();
  // handle
  ctx.strokeStyle = '#2c3e50'; ctx.lineWidth = s * 0.035;
  ctx.beginPath(); ctx.arc(0, -h / 2, s * 0.06, Math.PI, 0); ctx.stroke();
  const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  grad.addColorStop(0, '#5d6d7e'); grad.addColorStop(1, '#212f3d');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.moveTo(-tw / 2, -h / 2); ctx.lineTo(tw / 2, -h / 2); ctx.lineTo(bw / 2, h / 2); ctx.lineTo(-bw / 2, h / 2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.round(s * 0.19)}px "Trebuchet MS", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(trainWeight(badgePose.i)), 0, s * 0.02);
  ctx.restore();
}

function drawArrow(x, y, ang, fill, stroke, scale = 1) {
  const s = CS;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang); ctx.scale(scale, scale);
  ctx.beginPath(); ctx.moveTo(s * 0.13, 0); ctx.lineTo(-s * 0.07, -s * 0.12); ctx.lineTo(-s * 0.07, s * 0.12); ctx.closePath();
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.save(); ctx.translate(s * 0.02, s * 0.03); ctx.fill(); ctx.restore();
  ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 2;
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

// ----- Switches -----
function drawSwitch(c, px, py) {
  const sw = switches.get(c.y * cols + c.x);
  const s = CS;
  if (sw.merge) {
    blitTrack([[sw.stem, sw.a], [sw.stem, sw.b]], 'fixed', px, py);
    return;
  }
  const state = switchState(sw.k);
  const active = state ? sw.b : sw.a, idle = state ? sw.a : sw.b;
  // the other branch: real track, faded (the grey 'dim' style vanished on Storstaden's paving)
  ctx.save(); ctx.globalAlpha = 0.65; blitTrack([[sw.stem, idle]], 'fixed', px, py); ctx.restore();
  blitTrack([[sw.stem, active]], 'fixed', px, py);
  // Yellow arrow on the active branch: where the train goes next time it comes from the stem
  const e = edgePoint(c.x, c.y, active);
  drawArrow(e.x * s - DX[active] * s * 0.2, e.y * s - DY[active] * s * 0.2, Math.atan2(DY[active], DX[active]), '#f1c40f', '#7d6608');
  if (sw.lever) {
    // A box in the lever's colour beside the stem: this switch is set by that lever
    const side = (sw.stem + 1) % 4 === sw.a || (sw.stem + 1) % 4 === sw.b ? (sw.stem + 3) % 4 : (sw.stem + 1) % 4;
    const bx = px + s / 2 + DX[sw.stem] * s * 0.22 + DX[side] * s * 0.36, by = py + s / 2 + DY[sw.stem] * s * 0.22 + DY[side] * s * 0.36;
    const w = s * 0.18;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(bx - w / 2 + s * 0.03, by - w / 2 + s * 0.04, w, w);
    ctx.fillStyle = sw.color; ctx.fillRect(bx - w / 2, by - w / 2, w, w);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, s * 0.02); ctx.strokeRect(bx - w / 2, by - w / 2, w, w);
  }
}

// ----- Tunnels -----
// Part 1: the short track stub in front of the opening (under the train)
function drawPortalBase(c, px, py) {
  const pt = portals.get(c.y * cols + c.x);
  const s = CS;
  ctx.save();
  const sx = px + (DX[pt.side] > 0 ? s * 0.6 : 0), sy = py + (DY[pt.side] > 0 ? s * 0.6 : 0);
  ctx.beginPath();
  ctx.rect(sx, sy, DX[pt.side] ? s * 0.4 : s, DY[pt.side] ? s * 0.4 : s);
  ctx.clip();
  blitTrack([[pt.side, opp(pt.side)]], 'fixed', px, py);
  ctx.restore();
}

// Part 2: the hill with the portal (over the train, so it disappears inside)
function drawPortalHill(c, px, py) {
  const pt = portals.get(c.y * cols + c.x);
  drawTunnelPortal(ctx, px, py, CS, pt.side, pt.color);
}

// A tunnel portal on any canvas (also the editor's tool icon), seen from above like the rest
// of the board: a grassy hill casting a shadow, the top of a stone headwall and a low,
// foreshortened arch over the dark opening facing `side`. The wall top and the arch stones
// have the tunnel's colour, so the two ends of a tunnel are easy to pair. Drawn in cell
// units, in a frame where the opening faces down (+y); the frame is rotated to the real side.
function drawTunnelPortal(g, px, py, s, side, color) {
  const th = theme();
  const rot = Math.atan2(DY[side], DX[side]) - Math.PI / 2;
  // world directions (light from the top-left, shadow to the bottom-right) in the rotated frame
  const cr = Math.cos(-rot), sr = Math.sin(-rot);
  const toFrame = (x, y) => [x * cr - y * sr, x * sr + y * cr];
  const [lx, ly] = toFrame(-0.25, -0.3);
  const [shx, shy] = toFrame(0.06, 0.08);
  const GROUND = 0.32;                // where the portal face meets the ground
  const TOP = 0.15;                   // top edge of the face (foreshortened, seen from above)
  const RX0 = 0.21, RX1 = 0.29;       // arch: inner and outer half-width
  const RY0 = 0.12, RY1 = 0.16;       // arch: inner and outer height (squashed)
  g.save();
  g.translate(px + s / 2, py + s / 2);
  g.rotate(rot);
  g.scale(s, s);

  const hill = () => {
    g.beginPath();
    g.moveTo(-0.47, TOP + 0.02);
    g.bezierCurveTo(-0.58, -0.28, -0.32, -0.5, 0, -0.5);
    g.bezierCurveTo(0.32, -0.5, 0.58, -0.28, 0.47, TOP + 0.02);
    g.closePath();
  };
  // Shadow on the ground
  g.save(); g.translate(shx, shy); hill(); g.fillStyle = 'rgba(0,0,0,.25)'; g.fill(); g.restore();

  // Hill top: lit from the top-left, darker towards the foot
  const col = th.hill;
  hill();
  const hg = g.createRadialGradient(lx * 0.7, -0.12 + ly * 0.7, 0.03, 0, -0.08, 0.62);
  hg.addColorStop(0, col[0]); hg.addColorStop(0.55, col[1]); hg.addColorStop(1, col[2]);
  g.fillStyle = hg; g.fill();
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 0.014; g.stroke();
  // a few bushes and stones on the hill
  for (const [bx, by, br] of [[-0.24, -0.22, 0.07], [0.27, -0.12, 0.06], [0.04, -0.36, 0.05]]) {
    g.fillStyle = 'rgba(0,0,0,.2)';
    g.beginPath(); g.arc(bx + shx * 0.4, by + shy * 0.4, br, 0, 7); g.fill();
    g.fillStyle = th.bush[0];
    g.beginPath(); g.arc(bx, by, br, 0, 7); g.fill();
    g.fillStyle = th.bush[1];
    g.beginPath(); g.arc(bx + lx * 0.08, by + ly * 0.08, br * 0.5, 0, 7); g.fill();
  }
  g.fillStyle = '#9e978c';
  for (const [sx, sy] of [[0.15, -0.3], [-0.1, -0.05]]) {
    g.beginPath(); g.ellipse(sx, sy, 0.03, 0.022, 0.4, 0, 7); g.fill();
  }

  // Portal face: a low strip of stone wall
  const face = g.createLinearGradient(0, TOP, 0, GROUND);
  face.addColorStop(0, '#d6d0c4'); face.addColorStop(1, '#9a9387');
  g.fillStyle = face;
  g.fillRect(-0.42, TOP, 0.84, GROUND - TOP);
  g.strokeStyle = 'rgba(90,80,70,.4)'; g.lineWidth = 0.01;
  g.beginPath();
  g.moveTo(-0.42, (TOP + GROUND) / 2); g.lineTo(0.42, (TOP + GROUND) / 2);
  for (const x of [-0.36, 0.36]) { g.moveTo(x, TOP); g.lineTo(x, (TOP + GROUND) / 2); }
  for (const x of [-0.32, 0.32]) { g.moveTo(x, (TOP + GROUND) / 2); g.lineTo(x, GROUND); }
  g.stroke();

  // Top of the wall seen from above: coping stones in the tunnel's colour
  const CT = TOP - 0.08;
  roundRectPath(g, -0.46, CT, 0.92, 0.09, 0.025);
  g.fillStyle = color; g.fill();
  const cs = g.createLinearGradient(0, CT, 0, TOP + 0.01);
  cs.addColorStop(0, 'rgba(255,255,255,.4)'); cs.addColorStop(1, 'rgba(0,0,0,.15)');
  g.fillStyle = cs; g.fill();
  g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 0.014; g.stroke();
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.01;
  g.beginPath();
  for (const x of [-0.27, -0.09, 0.09, 0.27]) { g.moveTo(x, CT + 0.01); g.lineTo(x, TOP); }
  g.stroke();
  if (th.snow) {
    g.fillStyle = 'rgba(255,255,255,.95)';
    roundRectPath(g, -0.45, CT, 0.9, 0.04, 0.02); g.fill();
  }

  // Arch stones in the tunnel's colour, squashed because we look at the face from above
  g.beginPath();
  g.ellipse(0, GROUND, RX1, RY1, 0, Math.PI, 0);
  g.ellipse(0, GROUND, RX0, RY0, 0, 0, Math.PI, true);
  g.closePath();
  g.fillStyle = color; g.fill();
  g.fillStyle = 'rgba(0,0,0,.12)'; g.fill();
  g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 0.012; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 0.01;
  g.beginPath();
  for (let k = 1; k < 6; k++) {
    const a = Math.PI + k * Math.PI / 6;
    g.moveTo(Math.cos(a) * RX0, GROUND + Math.sin(a) * RY0);
    g.lineTo(Math.cos(a) * RX1, GROUND + Math.sin(a) * RY1);
  }
  g.stroke();

  // Dark opening with the rails fading into it
  g.beginPath();
  g.ellipse(0, GROUND, RX0, RY0, 0, Math.PI, 0);
  g.closePath();
  const hole = g.createLinearGradient(0, GROUND, 0, GROUND - RY0);
  hole.addColorStop(0, '#2c2c2c'); hole.addColorStop(1, '#050505');
  g.fillStyle = hole; g.fill();
  const rail = g.createLinearGradient(0, GROUND + 0.02, 0, GROUND - RY0 * 0.8);
  rail.addColorStop(0, 'rgba(215,222,226,.9)'); rail.addColorStop(1, 'rgba(215,222,226,0)');
  g.strokeStyle = rail; g.lineWidth = 0.028;
  g.beginPath();
  g.moveTo(-0.17, GROUND + 0.02); g.lineTo(-0.13, GROUND - RY0 * 0.8);
  g.moveTo(0.17, GROUND + 0.02); g.lineTo(0.13, GROUND - RY0 * 0.8);
  g.stroke();
  g.restore();
}

// ----- Coins -----
function drawCoin(cx, cy, k) {
  const s = CS;
  const bob = Math.sin(time * 3 + k) * s * 0.04 - s * 0.05;
  const sq = Math.cos(time * 2 + k);           // spinning: -1..1
  const w = Math.max(0.08, Math.abs(sq)), r = s * 0.14;
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath(); ctx.ellipse(cx + s * 0.04, cy + s * 0.16, r * (0.5 + 0.5 * w), r * 0.35, 0, 0, 7); ctx.fill();
  ctx.save();
  ctx.translate(cx, cy + bob);
  // edge (thickness)
  ctx.fillStyle = '#a67c00';
  ctx.beginPath(); ctx.ellipse(s * 0.02 * Math.sign(sq || 1), 0, r * w, r, 0, 0, 7); ctx.fill();
  // face
  const grad = ctx.createRadialGradient(-r * 0.3 * w, -r * 0.35, r * 0.05, 0, 0, r);
  grad.addColorStop(0, '#fff6c2'); grad.addColorStop(0.45, '#f7d145'); grad.addColorStop(1, '#c99a06');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.ellipse(0, 0, r * w, r, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(160,110,0,.7)'; ctx.lineWidth = Math.max(1, s * 0.014);
  ctx.beginPath(); ctx.ellipse(0, 0, r * w * 0.68, r * 0.68, 0, 0, 7); ctx.stroke();
  ctx.restore();
}

// ----- Train -----
// One car (locomotive or wagon) centred at (x, y) on canvas g, heading ang, cell size s.
// pal = [light, mid, dark, trim] colours (LOOK or TRAIN_LOOKS).
// fx (optional) = { roll, lean, tip, tipSide }: roll = distance travelled (turns the wheels),
// lean = -1..1 in curves, tip = 0..1 when the car falls over after a crash.
function drawCarAt(g, x, y, ang, s, kind, pal, loaded = false, fx = null) {
  const L = s * 0.62, Wd = s * 0.38;
  if (fx && fx.tip > 0) return drawTippedCar(g, x, y, ang, s, kind, pal, loaded, fx.tip, fx.tipSide);
  const leanY = -(fx ? fx.lean : 0) * Wd * 0.12;   // the body swings out of the curve
  // shadow on the ground (offset in world space, not rotated with the car)
  g.save();
  g.translate(x + s * SH.x * 2, y + s * SH.y * 2);
  g.rotate(ang);
  g.translate(0, leanY * 1.6);
  g.fillStyle = 'rgba(0,0,0,.28)';
  roundRectPath(g, -L / 2, -Wd / 2, L, Wd, s * 0.07); g.fill();
  g.restore();

  g.save();
  g.translate(x, y);
  g.rotate(ang);
  drawWheels(g, L, Wd, kind, fx ? fx.roll : 0);
  g.translate(0, leanY);
  drawCarTop(g, L, Wd, s, ang, kind, pal, loaded);
  g.restore();
}

// Wheels peeking out under the car. Light spokes run over the top of each turning wheel, and
// the locomotive has side rods that move back and forth with the wheels.
function drawWheels(g, L, Wd, kind, roll) {
  const phase = roll / 0.09;                       // wheel radius 0.09 cells
  const ww = L * 0.16, wd = Wd * 0.12;
  for (const wx of [-0.3, 0, 0.3]) for (const sy of [-1, 1]) {
    const y0 = sy > 0 ? Wd / 2 - wd * 0.3 : -Wd / 2 - wd * 0.7;
    g.fillStyle = '#1b1b1b'; g.fillRect(wx * L - ww / 2, y0, ww, wd);
    g.fillStyle = 'rgba(210,210,210,.85)';
    for (let k = 0; k < 3; k++) {
      const a = phase + k * Math.PI * 2 / 3;
      if (Math.sin(a) < 0) continue;               // only the upper half of the wheel shows
      g.fillRect(wx * L + Math.cos(a) * ww * 0.4 - ww * 0.05, y0, ww * 0.1, wd);
    }
  }
  if (kind !== 'loco') return;
  const off = Math.cos(phase) * L * 0.05;
  g.lineCap = 'round';
  for (const sy of [-1, 1]) {
    const yy = sy * (Wd / 2 + wd * 0.45);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = Wd * 0.07;
    g.beginPath(); g.moveTo(-0.3 * L + off, yy + Wd * 0.03); g.lineTo(0.3 * L + off, yy + Wd * 0.03); g.stroke();
    g.strokeStyle = '#d5dbdf'; g.lineWidth = Wd * 0.06;
    g.beginPath(); g.moveTo(-0.3 * L + off, yy); g.lineTo(0.3 * L + off, yy); g.stroke();
    g.fillStyle = '#c0392b';
    for (const wx of [-0.3, 0, 0.3]) { g.beginPath(); g.arc(wx * L + off, yy, Wd * 0.045, 0, 7); g.fill(); }
  }
}

// The car seen from above (chassis and body), centred at the origin, heading along +x
function drawCarTop(g, L, Wd, s, ang, kind, pal, loaded) {
  g.fillStyle = '#2b2b2b';
  roundRectPath(g, -L / 2, -Wd * 0.44, kind === 'express' ? L * 0.8 : L, Wd * 0.88, s * 0.04); g.fill();
  // light direction across the car (top-left in world -> depends on heading)
  const lightSide = Math.sin(ang + Math.PI / 4) > 0 ? -1 : 1; // which long side faces the light
  const across = (c0, c1, c2, y0, y1) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    if (lightSide < 0) { gr.addColorStop(0, c0); gr.addColorStop(0.35, c1); gr.addColorStop(1, c2); }
    else { gr.addColorStop(0, c2); gr.addColorStop(0.65, c1); gr.addColorStop(1, c0); }
    return gr;
  };
  if (kind === 'express') {
    // Express (electric): a long smooth body with a rounded nose, a white stripe along the
    // roof, a dark windscreen at the front and a pantograph on top.
    const body = () => {
      g.beginPath();
      g.moveTo(-L * 0.48, -Wd * 0.44);
      g.lineTo(L * 0.14, -Wd * 0.44);
      g.quadraticCurveTo(L * 0.5, -Wd * 0.42, L * 0.53, 0);
      g.quadraticCurveTo(L * 0.5, Wd * 0.42, L * 0.14, Wd * 0.44);
      g.lineTo(-L * 0.48, Wd * 0.44);
      g.closePath();
    };
    g.fillStyle = across(pal[0], pal[1], pal[2], -Wd * 0.44, Wd * 0.44);
    body(); g.fill();
    g.strokeStyle = pal[3]; g.lineWidth = Wd * 0.05; body(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.8)';
    g.fillRect(-L * 0.46, -Wd * 0.07, L * 0.62, Wd * 0.14);
    const glass = g.createLinearGradient(L * 0.2, 0, L * 0.48, 0);
    glass.addColorStop(0, '#1b2631'); glass.addColorStop(1, '#5d6d7e');
    g.fillStyle = glass;
    g.beginPath();
    g.moveTo(L * 0.22, -Wd * 0.3);
    g.quadraticCurveTo(L * 0.44, -Wd * 0.26, L * 0.46, 0);
    g.quadraticCurveTo(L * 0.44, Wd * 0.26, L * 0.22, Wd * 0.3);
    g.closePath(); g.fill();
    g.strokeStyle = '#4d5656'; g.lineWidth = Wd * 0.05; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(-L * 0.3, -Wd * 0.2); g.lineTo(-L * 0.18, 0); g.lineTo(-L * 0.3, Wd * 0.2); g.lineTo(-L * 0.42, 0); g.closePath(); g.stroke();
    const glow = g.createRadialGradient(L * 0.53, 0, 0, L * 0.53, 0, Wd * 0.5);
    glow.addColorStop(0, 'rgba(255,245,170,.9)'); glow.addColorStop(1, 'rgba(255,245,170,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(L * 0.53, 0, Wd * 0.5, 0, 7); g.fill();
    g.fillStyle = '#fffbe0'; g.beginPath(); g.arc(L * 0.52, 0, Wd * 0.08, 0, 7); g.fill();
  } else if (kind === 'loco') {
    // boiler (a cylinder seen from above)
    g.fillStyle = across(pal[0], pal[1], pal[2], -Wd * 0.36, Wd * 0.36);
    roundRectPath(g, -L * 0.08, -Wd * 0.36, L * 0.56, Wd * 0.72, Wd * 0.2); g.fill();
    g.fillStyle = 'rgba(241,196,15,.85)';
    for (const bx of [0.08, 0.28]) g.fillRect(bx * L, -Wd * 0.36, L * 0.03, Wd * 0.72);
    // smokebox front
    g.fillStyle = across('#777', '#333', '#111', -Wd * 0.36, Wd * 0.36);
    roundRectPath(g, L * 0.4, -Wd * 0.36, L * 0.1, Wd * 0.72, Wd * 0.12); g.fill();
    // dome and chimney
    const dome = g.createRadialGradient(L * 0.14 - Wd * 0.05, -Wd * 0.06, 1, L * 0.16, 0, Wd * 0.14);
    dome.addColorStop(0, '#fff3b0'); dome.addColorStop(1, '#b7950b');
    g.fillStyle = dome; g.beginPath(); g.arc(L * 0.16, 0, Wd * 0.13, 0, 7); g.fill();
    const ch = g.createRadialGradient(L * 0.33 - Wd * 0.06, -Wd * 0.06, 1, L * 0.34, 0, Wd * 0.19);
    ch.addColorStop(0, '#888'); ch.addColorStop(1, '#111');
    g.fillStyle = ch; g.beginPath(); g.arc(L * 0.34, 0, Wd * 0.18, 0, 7); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.arc(L * 0.34, 0, Wd * 0.09, 0, 7); g.fill();
    // cab: walls + raised roof
    g.fillStyle = pal[3];
    roundRectPath(g, -L / 2, -Wd * 0.46, L * 0.44, Wd * 0.92, s * 0.03); g.fill();
    g.fillStyle = across('#6b6b6b', '#2e2e2e', '#111', -Wd * 0.42, Wd * 0.42);
    roundRectPath(g, -L / 2 + L * 0.03, -Wd * 0.4, L * 0.38, Wd * 0.8, s * 0.03); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-L / 2 + L * 0.05, 0); g.lineTo(-L / 2 + L * 0.39, 0); g.stroke();
    // lamp with glow
    const glow = g.createRadialGradient(L / 2, 0, 0, L / 2, 0, Wd * 0.5);
    glow.addColorStop(0, 'rgba(255,245,170,.9)'); glow.addColorStop(1, 'rgba(255,245,170,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(L / 2, 0, Wd * 0.5, 0, 7); g.fill();
    g.fillStyle = '#fffbe0'; g.beginPath(); g.arc(L / 2, 0, Wd * 0.09, 0, 7); g.fill();
  } else {
    g.fillStyle = pal[3];
    roundRectPath(g, -L * 0.48, -Wd * 0.46, L * 0.96, Wd * 0.92, s * 0.04); g.fill();
    // windows along both sides
    g.fillStyle = 'rgba(200,235,255,.85)';
    for (let k = 0; k < 4; k++) for (const sy of [-1, 1]) g.fillRect(-L * 0.36 + k * L * 0.2, sy * Wd * 0.43 - Wd * 0.025, L * 0.1, Wd * 0.05);
    // curved roof
    g.fillStyle = across(pal[0], pal[1], pal[2], -Wd * 0.38, Wd * 0.38);
    roundRectPath(g, -L * 0.45, -Wd * 0.38, L * 0.9, Wd * 0.76, s * 0.05); g.fill();
    g.fillStyle = 'rgba(255,255,255,.3)';
    g.fillRect(-L * 0.42, -Wd * 0.02, L * 0.84, Wd * 0.04);
    // roof vents
    g.fillStyle = 'rgba(0,0,0,.35)';
    for (const vx of [-0.22, 0.22]) { g.beginPath(); g.arc(vx * L, 0, Wd * 0.07, 0, 7); g.fill(); }
    if (loaded) drawCrate(g, 0, 0, Wd * 0.62);
  }
}

// A car falling onto its side (tip 0..1, side = +1 or -1 across the track). Seen from above,
// the roof gets narrower while the side of the car comes into view, wheels and all.
function drawTippedCar(g, x, y, ang, s, kind, pal, loaded, tip, side) {
  const L = s * 0.62, Wd = s * 0.38, H = Wd * 0.8;
  const th = tip * Math.PI / 2, ct = Math.cos(th), st = Math.sin(th);
  const yc = Wd / 2 - Wd * ct;          // edge of the underside
  const ya = yc + H * st;               // where the side meets the roof
  const yb = ya + Wd * ct;              // far edge of the roof
  const frame = (dx, dy) => { g.translate(x + dx, y + dy); g.rotate(ang); if (side < 0) g.scale(1, -1); };
  g.save();
  frame(s * SH.x * 1.4, s * SH.y * 1.4);
  g.fillStyle = 'rgba(0,0,0,.28)';
  roundRectPath(g, -L / 2, yc - Wd * 0.1 * st, L, yb - yc + Wd * 0.1 * st, s * 0.05); g.fill();
  g.restore();
  g.save();
  frame(0, 0);
  if (st > 0.05) {
    // wheels sticking out from the underside
    const r = L * 0.085;
    for (const wx of kind === 'loco' ? [-0.3, 0, 0.3] : [-0.32, 0.32]) {
      g.fillStyle = '#1b1b1b';
      g.beginPath(); g.ellipse(wx * L, yc - r * 0.35 * st, r, r * st, 0, 0, 7); g.fill();
      g.fillStyle = kind === 'loco' ? '#c0392b' : '#7f8c8d';
      g.beginPath(); g.ellipse(wx * L, yc - r * 0.35 * st, r * 0.45, r * 0.45 * st, 0, 0, 7); g.fill();
    }
    // the side of the car: dark chassis strip, then the body
    const sideH = ya - yc;
    g.fillStyle = '#2b2b2b'; g.fillRect(-L / 2, yc, L, sideH * 0.22);
    const body = g.createLinearGradient(0, yc, 0, ya);
    body.addColorStop(0, pal[2]); body.addColorStop(1, pal[0]);
    if (kind === 'loco') {
      g.fillStyle = pal[3]; g.fillRect(-L / 2, yc + sideH * 0.2, L * 0.44, sideH * 0.8);
      g.fillStyle = 'rgba(200,235,255,.85)'; g.fillRect(-L * 0.4, yc + sideH * 0.45, L * 0.2, sideH * 0.35);
      g.fillStyle = body; g.fillRect(-L * 0.06, yc + sideH * 0.25, L * 0.48, sideH * 0.6);
      g.fillStyle = '#222'; g.fillRect(L * 0.4, yc + sideH * 0.25, L * 0.1, sideH * 0.6);
    } else {
      g.fillStyle = body; g.fillRect(-L * 0.48, yc + sideH * 0.2, L * 0.96, sideH * 0.8);
      g.fillStyle = 'rgba(200,235,255,.85)';
      for (let k = 0; k < 4; k++) g.fillRect(-L * 0.38 + k * L * 0.2, yc + sideH * 0.45, L * 0.12, sideH * 0.3);
    }
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1;
    g.strokeRect(-L / 2, yc, L, sideH);
  }
  if (ct > 0.03) {
    g.translate(0, (ya + yb) / 2);
    g.scale(1, ct);
    drawCarTop(g, L, Wd, s, ang, kind, pal, loaded);
  }
  g.restore();
}

// How much a train leans at distance d: the turn over the next and last quarter cell
function leanAt(tr, d) {
  if (!run || mode !== 'run' || run.ended) return 0;
  const lo = d - 0.25, hi = Math.min(d + 0.25, tr.total - 0.04);
  if (hi <= lo + 0.1) return 0;
  const a = poseAt(tr, lo), b = poseAt(tr, hi);
  if (a.hidden || b.hidden) return 0;
  let da = b.ang - a.ang;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  return Math.max(-1, Math.min(1, da * 0.5 / (hi - lo)));
}

// True when the run ended in a real crash for this train (the cars tip over)
const crashed = (tr) => run && run.ended && tr.crash;

// k = 0 for the locomotive, 1, 2, ... for the wagons behind it
function drawCar(tr, d, kind, pal, loaded, k, spin = 0) {
  const p = poseAt(tr, d);
  if (p.hidden) return;
  const fx = { roll: d + spin, lean: leanAt(tr, d), tip: 0, tipSide: 1 };
  let ang = p.ang;
  if (crashed(tr)) {
    const t = Math.max(0, Math.min(1, (run.endT - 0.05 - k * 0.08) / 0.4));
    const e = 1 - (1 - t) * (1 - t);
    fx.tipSide = k % 2 ? -1 : 1;
    fx.tip = e * (k ? 1 : 0.85);
    ang += fx.tipSide * e * (k ? 0.35 : 0.2);
  }
  drawCarAt(ctx, p.x * CS, p.y * CS, ang, CS, kind, pal, loaded, fx);
}

// Too heavy for a hill: the wheels slip for a moment, then the train rolls back down
function rollBack(tr) {
  if (!run || !run.ended || !tr.stall) return { back: 0, spin: 0 };
  const t = Math.max(0, Math.min(1, (run.endT - 0.45) / 0.8));
  return { back: 0.55 * t * t * (3 - 2 * t), spin: Math.min(run.endT, 0.45) * 4 };
}

// A train waiting at its start station (no run yet)
const idlePlan = (td) => makePlan(td, [{ x: td.start.x, y: td.start.y, from: opp(td.dir), to: td.dir, kind: 'start' }], [0]);

function drawTrains() {
  badgePoses = [];
  trainDefs.forEach((td, i) => { if (td.start) drawTrain(i); });
}

function drawTrain(i) {
  const td = trainDefs[i];
  const tr = run ? run.trains[i] : idlePlan(td);
  const rb = rollBack(tr);
  const d = tr.dist - rb.back;
  // With two trains each has its own colour (stations in the same colour)
  const look = multi() ? TRAIN_LOOKS[i] : null;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, cols * CS, rows * CS); ctx.clip();
  // After a crash the wagons roll on a little and pile up behind the locomotive
  const squeeze = crashed(tr) ? Math.min(1, run.endT / 0.4) * 0.12 : 0;
  // Wagons are filled from the locomotive backwards. At a stop, wagons slide on to the back of
  // the train (or off it, to wait beside the track) while the train stands there.
  const load = currentLoad(i);
  const t = run ? run.t : 0, n = run ? wagonsAt(tr, t) : td.wagons;
  const { pals, left } = wagonColours(i, t);
  const ev = run ? (tr.wev || []).find((e) => t >= e.t && t < e.t + COUPLE_T) : null;
  const f = ev ? smooth((t - ev.t) / COUPLE_T) : 1;
  for (let k = n; k >= 1; k--) {
    const dk = d - CAR_GAP * k * (1 - squeeze);
    if (ev && k > ev.before) drawSliding(parkedPose(ev.idx, k - ev.before - 1, ev.wagons - ev.before), poseAt(tr, dk), f, pals[k - 1], k <= load);
    else drawCar(tr, dk, 'wagon', pals[k - 1], k <= load, k, rb.spin);
  }
  if (ev && ev.wagons < ev.before) {
    const gone = left.get(ev.idx) || [];
    gone.forEach((pal, j) => drawSliding(poseAt(tr, d - CAR_GAP * (ev.wagons + j + 1)), parkedPose(ev.idx, j, gone.length), f, pal, false));
  }
  // After a bridge collapse the locomotive sinks
  const sinking = run && run.ended && tr.sink;
  if (sinking) ctx.globalAlpha = Math.max(0, 1 - run.endT / 0.7);
  drawCar(tr, d, td.speed > 1 ? 'express' : 'loco', look ? look.loco : LOOK.loco, false, 0, rb.spin);
  ctx.restore();
  const pose = poseAt(tr, d);
  badgePoses.push({ i, x: pose.x, y: pose.y, hidden: pose.hidden || sinking });
}

// Coupling at a stop: how long a wagon takes to slide on or off (time units; the halt is WAIT_T)
const COUPLE_T = 1;
const PARKED_SCALE = 0.6;
const smooth = (u) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };

// Colours of train i's wagons at time t (locomotive first), and the wagons it has left at
// stops (cell index -> colours). Coupled wagons keep the colour they had while parked.
function wagonColours(i, t) {
  const td = trainDefs[i], look = multi() ? TRAIN_LOOKS[i] : null;
  const pals = [];
  for (let k = 1; k <= td.wagons; k++) pals.push(look ? WAGON_PAL[look.wagon] : wagonPalette(k));
  const left = new Map();
  if (run && run.trains[i]) {
    for (const e of run.trains[i].wev || []) {
      if (t < e.t) break;
      if (e.wagons > e.before) for (let j = e.before; j < e.wagons; j++) pals.push(WAGON_PAL[PARKED_PAL]);
      else if (e.wagons < e.before) left.set(e.idx, pals.splice(e.wagons));
    }
  }
  return { pals, left };
}

// Where parked wagon j of `count` stands at a stop: beside the track, opposite the platform
function parkedPose(idx, j, count) {
  const st = stopAt.get(idx), x = idx % cols + 0.5, y = Math.floor(idx / cols) + 0.5;
  const along = count > 1 ? (j - (count - 1) / 2) * 0.42 : 0;
  return st.ns ? { x: x - 0.37, y: y + along, ang: Math.PI / 2, scale: PARKED_SCALE } : { x: x + along, y: y + 0.37, ang: 0, scale: PARKED_SCALE };
}

// A wagon on its way between two poses (f = 0: at a, 1: at b)
function drawSliding(a, b, f, pal, loaded) {
  let da = b.ang - a.ang;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  // a wagon can stand either way round: turn the short way
  if (da > Math.PI / 2) da -= Math.PI; else if (da < -Math.PI / 2) da += Math.PI;
  const sc = (a.scale || 1) + ((b.scale || 1) - (a.scale || 1)) * f;
  drawCarAt(ctx, (a.x + (b.x - a.x) * f) * CS, (a.y + (b.y - a.y) * f) * CS, a.ang + da * f, CS * sc, 'wagon', pal, loaded, null);
}

// A puff of steam from both sides of a locomotive (when it starts and when it stops)
function steamPuff(tr, d) {
  const p = poseAt(tr, d);
  if (p.hidden) return;
  const nx = -Math.sin(p.ang), ny = Math.cos(p.ang);
  for (let i = 0; i < 12; i++) {
    const side = i % 2 ? 1 : -1, sp = 0.5 + Math.random() * 0.6;
    const along = (Math.random() - 0.3) * 0.25;
    particles.push({
      kind: 'steam', x: p.x + nx * side * 0.2 + Math.cos(p.ang) * along, y: p.y + ny * side * 0.2 + Math.sin(p.ang) * along,
      vx: nx * side * sp + (Math.random() - 0.5) * 0.3, vy: ny * side * sp + (Math.random() - 0.5) * 0.3 - 0.1,
      life: 0.7 + Math.random() * 0.5, max: 1.2, r: 0.05 + Math.random() * 0.04,
    });
  }
}

// Crash: a bright star that pops up where the train hit
function drawCrashStar(x, y, t) {
  const s = CS, pop = Math.min(1, t / 0.15), r = s * 0.34 * (0.6 + 0.4 * pop);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(0.2 + t * 0.3);
  const star = (ro, ri) => {
    ctx.beginPath();
    for (let k = 0; k < 20; k++) {
      const a = k * Math.PI / 10, rr = k % 2 ? ri : ro * (k % 4 ? 0.8 : 1);
      k ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(rr, 0);
    }
    ctx.closePath();
  };
  ctx.globalAlpha = 0.95;
  star(r, r * 0.5); ctx.fillStyle = '#e74c3c'; ctx.fill();
  ctx.lineWidth = Math.max(1.5, s * 0.02); ctx.strokeStyle = '#fff'; ctx.stroke();
  star(r * 0.65, r * 0.33); ctx.fillStyle = '#f39c12'; ctx.fill();
  star(r * 0.35, r * 0.18); ctx.fillStyle = '#f9e79f'; ctx.fill();
  ctx.restore();
}

// ----- Life on the map: cloud shadows, butterflies, birds and so on (decoration only) -----
// What moves depends on the world (theme().air).
// Höstskogen: leaves drifting down and tumbling
function drawFallingLeaves(W, H, s) {
  const cols4 = ['#d35400', '#e67e22', '#c0392b', '#f1c40f'];
  const n = Math.max(3, Math.round(cols * rows / 10));
  for (let i = 0; i < n; i++) {
    const sp = 0.25 + hash(i * 3.1) * 0.2, life = (H + 2 * s) / (sp * s);
    const t = (time + hash(i * 7.7) * life) % life;
    const y = -s + t * sp * s, x = hash(i * 1.3) * W + Math.sin(t * 1.4 + i) * s * 0.4 + t * s * 0.1;
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * 2 + i);
    ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(t * 3 + i)));
    ctx.fillStyle = cols4[i % 4];
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.05, s * 0.025, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
}

// Vinterfjället: snow falling slowly, drifting with the wind
function drawSnowfall(W, H, s) {
  const n = Math.round(cols * rows * 0.9);
  for (let i = 0; i < n; i++) {
    const sp = 0.35 + hash(i * 3.3) * 0.35, life = (H + s) / (sp * s);
    const t = (time + hash(i * 5.9) * life) % life;
    const y = -s * 0.5 + t * sp * s, x = (hash(i * 1.7) * (W + s) + t * s * 0.15 + Math.sin(t * 1.1 + i) * s * 0.15) % (W + s);
    const r = s * (0.012 + hash(i * 9.1) * 0.016);
    ctx.fillStyle = 'rgba(120,140,170,.25)'; ctx.beginPath(); ctx.arc(x + s * 0.05, y + s * 0.07, r, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
}

// Vulkanen: grey ash drifting down
function drawAsh(W, H, s) {
  const n = Math.round(cols * rows * 0.3);
  for (let i = 0; i < n; i++) {
    const sp = 0.2 + hash(i * 3.3) * 0.2, life = (H + s) / (sp * s);
    const t = (time + hash(i * 5.9) * life) % life;
    const y = -s * 0.5 + t * sp * s, x = (hash(i * 1.7) * (W + s) + t * s * 0.25 + Math.sin(t * 0.9 + i) * s * 0.2) % (W + s);
    ctx.fillStyle = 'rgba(70,60,58,.45)';
    ctx.beginPath(); ctx.ellipse(x, y, s * 0.02, s * 0.012, t + i, 0, 7); ctx.fill();
  }
}
// ... and sparks rising from the lava
function drawEmbers(s) {
  cells.forEach((c, j) => {
    if (c.terrain !== 'water') return;
    for (let k = 0; k < 2; k++) {
      const h = hash(c.seed * 11 + k), per = 2.2 + h * 1.5, u = ((time + h * 9) % per) / per;
      const x = (c.x + 0.2 + hash(c.seed * 3 + k) * 0.6) * s + Math.sin(u * 6 + j) * s * 0.08, y = (c.y + 0.6 - u * 1.3) * s;
      ctx.fillStyle = `rgba(255,${Math.round(220 - u * 120)},60,${(0.9 * (1 - u)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, s * 0.018 * (1 - u * 0.5), 0, 7); ctx.fill();
    }
  });
}

// Savannen: now and then a few zebras walk across the board, seen from above
function drawZebras(W, H, s) {
  const cycle = 24, k = Math.floor((time + 8) / cycle), ph = (time + 8) - k * cycle;
  const dir = hash(k + 0.7) < 0.5 ? 1 : -1, x0 = -1.5 * s + ph * 0.55 * s;
  if (x0 > W + 3 * s) return;
  const y0 = H * (0.2 + 0.6 * hash(k + 0.9));
  [[0, 0], [-0.9, 0.35], [-1.7, -0.2]].forEach(([dx, dy], i) => {
    const x = dir > 0 ? x0 + dx * s : W - x0 - dx * s, y = y0 + dy * s;
    ctx.save(); ctx.translate(x, y); ctx.scale(dir * 1.35, 1.35);
    drawZebraBody(s, Math.sin(ph * 7 + i * 2), i);
    ctx.restore();
  });
}

// One zebra seen from above, facing +x, centred on the origin (step: -1..1, the walking phase)
function drawZebraBody(s, step, i) {
  {
    // shadow
    ctx.fillStyle = 'rgba(40,25,0,.2)';
    ctx.beginPath(); ctx.ellipse(s * 0.05, s * 0.07, s * 0.2, s * 0.08, 0, 0, 7); ctx.fill();
    // legs (dark hooves stepping out from under the body)
    ctx.fillStyle = '#222';
    for (const [lx, ly, ph2] of [[0.1, -0.07, 1], [0.1, 0.07, -1], [-0.11, -0.07, -1], [-0.11, 0.07, 1]]) {
      ctx.beginPath(); ctx.arc((lx + step * ph2 * 0.03) * s, ly * s, s * 0.022, 0, 7); ctx.fill();
    }
    // tail
    ctx.strokeStyle = '#222'; ctx.lineWidth = Math.max(1, s * 0.012);
    ctx.beginPath(); ctx.moveTo(-s * 0.17, 0); ctx.lineTo(-s * 0.23, Math.sin(time * 4 + i) * s * 0.03); ctx.stroke();
    // body with stripes across it
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.18, s * 0.075, 0, 0, 7); ctx.fillStyle = '#fafafa'; ctx.fill(); ctx.clip();
    ctx.fillStyle = '#1e1e1e';
    for (let j = -5; j <= 5; j++) { ctx.fillRect(j * s * 0.034 - s * 0.008, -s * 0.1, s * 0.016, s * 0.2); }
    ctx.restore();
    // neck and head, bobbing as it walks
    const hy = step * s * 0.01;
    ctx.fillStyle = '#fafafa';
    ctx.beginPath(); ctx.ellipse(s * 0.2, hy, s * 0.07, s * 0.035, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#1e1e1e';
    for (const j of [0, 1]) ctx.fillRect(s * (0.17 + j * 0.035), hy - s * 0.035, s * 0.012, s * 0.07);
    ctx.beginPath(); ctx.ellipse(s * 0.27, hy, s * 0.03, s * 0.025, 0, 0, 7); ctx.fill(); // muzzle
    ctx.fillStyle = '#333';
    ctx.fillRect(s * 0.13, hy - s * 0.008, s * 0.1, s * 0.016); // mane
  }
}

// The herd's time: the run's time, and after a run that did not end on the zebras they walk on
function herdTime() {
  if (!run) return 0;
  if (!run.ended || run.reason === 'herd') return run.t;
  return run.tEnd + (time - run.endWall) * TRAIN_SPEED;
}

// The zebras' trail: a worn dirt path along the middle of the trail cells
function drawTrail() {
  const s = CS;
  for (const [w, col] of [[0.4, '#b48a4e'], [0.3, '#cfa86a']]) {
    ctx.strokeStyle = col; ctx.lineWidth = s * w; ctx.lineCap = 'butt';
    ctx.beginPath();
    for (const sg of herd.segs) {
      const a = edgePoint(sg.x, sg.y, sg.from), b = edgePoint(sg.x, sg.y, sg.to);
      ctx.moveTo(a.x * s, a.y * s);
      if (sg.to === opp(sg.from)) ctx.lineTo(b.x * s, b.y * s);
      else {
        // a quarter circle round the cell corner: its tangents meet in the cell's middle
        ctx.arcTo((sg.x + 0.5) * s, (sg.y + 0.5) * s, b.x * s, b.y * s, s * 0.5);
      }
    }
    ctx.stroke();
  }
  // hoof prints
  ctx.fillStyle = 'rgba(95,65,30,.35)';
  for (let d = 0.1; d < herd.lap; d += 0.23) {
    const p = herdPose(d), side = (Math.round(d / 0.23) % 2 ? 1 : -1) * 0.06;
    ctx.beginPath();
    ctx.arc((p.x - Math.sin(p.ang) * side) * s, (p.y + Math.cos(p.ang) * side) * s, s * 0.014, 0, 7);
    ctx.fill();
  }
}

// The herd walking along its trail
function drawHerd() {
  const s = CS, t = herdTime();
  herdAt(t).forEach((z, k) => {
    const d = herd.d0 + t * herd.v - CAR_GAP * k;
    ctx.save(); ctx.translate(z.x * s, z.y * s); ctx.rotate(z.ang); ctx.scale(1.45, 1.45);
    drawZebraBody(s, run ? Math.sin(d * 9 + k * 2) : 0, k);
    ctx.restore();
  });
}

// A clock on the station of a train that leaves late, counting down to its departure
function drawDepartureClock(c) {
  if (c.station !== 'start') return;
  const td = trainDefs[c.trainNo || 0];
  if (!td || !td.delay) return;
  const left = run ? td.delay - run.t : td.delay;
  if (left <= 0) return;
  const s = CS, r = s * 0.2, x = (c.x + 0.5) * s, y = (c.y + 0.5) * s - s * 0.02;
  ctx.fillStyle = 'rgba(0,0,0,.25)';
  ctx.beginPath(); ctx.arc(x + s * 0.02, y + s * 0.03, r, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  // the part of the wait that is left, as a slice that shrinks
  ctx.fillStyle = 'rgba(241,196,15,.85)';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r * 0.86, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * left / td.delay); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = (multi() ? TRAIN_LOOKS[c.trainNo || 0].arrow : '#2c3e50'); ctx.lineWidth = Math.max(2, s * 0.035);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
  ctx.fillStyle = '#2c3e50';
  ctx.font = `bold ${Math.round(s * 0.22)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(Math.ceil(left - 1e-6)), x, y + s * 0.01);
}

// Öknen: now and then a tumbleweed rolls and bounces across the board
function drawTumbleweed(W, H, s) {
  const cycle = 16, k = Math.floor((time + 5) / cycle), ph = (time + 5) - k * cycle;
  const x = -s + ph * 1.3 * s;
  if (x > W + s) return;
  const y0 = H * (0.2 + 0.6 * hash(k + 0.3)), hop = Math.abs(Math.sin(ph * 3.2)) * s * 0.18;
  const r = s * 0.17;
  ctx.fillStyle = 'rgba(80,50,20,.2)';
  ctx.beginPath(); ctx.ellipse(x + s * 0.06, y0 + s * 0.08, r * (1 - hop / s), r * 0.6, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(x, y0 - hop); ctx.rotate(ph * 4);
  ctx.strokeStyle = '#a0784a'; ctx.lineWidth = Math.max(1, s * 0.012);
  for (let j = 0; j < 9; j++) {
    const a = j * 0.7;
    ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.45, a, 0, 7); ctx.stroke();
  }
  ctx.strokeStyle = '#7a5a34';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.95, 0, 7); ctx.stroke();
  ctx.restore();
}

function drawAmbient() {
  const s = CS, W = cols * s, H = rows * s;
  const th = theme(), air = (k) => th.air.includes(k);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  // Cloud shadows drifting with the wind from the top-left
  const span = W + 8 * s;
  for (let i = 0; i < (air('clouds') ? 2 : 0); i++) {
    const x = ((time * 0.25 * s + i * span / 2) % span) - 4 * s;
    const y = H * (0.25 + 0.5 * i) + (x - W / 2) * 0.3;
    for (const [dx, dy, r] of [[0, 0, 1.3], [1.1, 0.3, 1.0], [-1.0, 0.35, 0.9], [0.3, -0.5, 0.9]]) {
      const cx = x + dx * s, cy = y + dy * s, rad = r * s;
      const gr = ctx.createRadialGradient(cx, cy, rad * 0.2, cx, cy, rad);
      gr.addColorStop(0, 'rgba(20,40,70,.055)'); gr.addColorStop(1, 'rgba(20,40,70,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, 7); ctx.fill();
    }
  }
  // Butterflies fluttering around
  if (air('butterflies')) {
    const n = cols * rows > 40 ? 2 : 1;
    const cols3 = ['#f7dc6f', '#fdfefe', '#f0a04b'];
    for (let i = 0; i < n; i++) {
      const pos = (t) => [
        W * (0.5 + 0.42 * Math.sin(t * 0.11 * (1 + i * 0.3) + i * 2.1)) + Math.sin(t * 1.7 + i) * s * 0.3,
        H * (0.5 + 0.42 * Math.sin(t * 0.083 * (1 + i * 0.5) + i * 4)) + Math.cos(t * 1.3 + i) * s * 0.25,
      ];
      const [x, y] = pos(time), [x2, y2] = pos(time + 0.05);
      const flap = 0.25 + 0.75 * Math.abs(Math.sin(time * 16 + i * 2));
      ctx.save();
      ctx.translate(x, y); ctx.rotate(Math.atan2(y2 - y, x2 - x));
      const w = s * 0.085;
      for (const [ox, oy, a] of [[s * 0.12, s * 0.16, 0.2], [0, 0, 1]]) {
        ctx.globalAlpha = a;
        for (const side of [-1, 1]) {
          ctx.fillStyle = a < 1 ? '#000' : cols3[i % 3];
          ctx.beginPath(); ctx.ellipse(ox + w * 0.25, oy + side * w * 0.55 * flap, w * 0.45, w * 0.55 * flap, 0, 0, 7); ctx.fill();
          ctx.beginPath(); ctx.ellipse(ox - w * 0.35, oy + side * w * 0.4 * flap, w * 0.32, w * 0.4 * flap, 0, 0, 7); ctx.fill();
        }
        ctx.fillStyle = '#3b2a20';
        ctx.fillRect(ox - w * 0.6, oy - w * 0.08, w * 1.2, w * 0.16);
      }
      ctx.restore();
    }
  }
  // Now and then a small flock of birds flies over, high up (far-away shadows)
  const cycle = 20, k = Math.floor((time + 12) / cycle), ph = (time + 12) - k * cycle;
  const fx = -s + ph * 1.8 * s;
  if (air('birds') && fx < W + 2 * s) {
    const fy = H * (0.2 + 0.6 * hash(k + 0.5));
    for (const [bx, by] of [[0, 0], [-0.45, -0.3], [-0.45, 0.3]]) {
      const x = fx + bx * s, y = fy + by * s + Math.sin(time * 2 + bx) * s * 0.05;
      // seen from above: wings spread across the flight, shorter when they beat up or down
      const span = s * 0.17 * (0.55 + 0.45 * Math.abs(Math.cos(time * 7 + by * 5)));
      for (const [ox, oy, col] of [[s * 0.7, s * 1.0, 'rgba(0,0,0,.13)'], [0, 0, '#34495e']]) {
        const bx0 = x + ox, by0 = y + oy;
        ctx.fillStyle = col;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(bx0 + s * 0.03, by0);
          ctx.quadraticCurveTo(bx0 + s * 0.04, by0 + side * span * 0.6, bx0 - s * 0.02, by0 + side * span);
          ctx.quadraticCurveTo(bx0 - s * 0.01, by0 + side * span * 0.4, bx0 - s * 0.04, by0);
          ctx.closePath(); ctx.fill();
        }
        ctx.beginPath(); ctx.ellipse(bx0, by0, s * 0.06, s * 0.018, 0, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.moveTo(bx0 - s * 0.05, by0); ctx.lineTo(bx0 - s * 0.1, by0 - s * 0.025); ctx.lineTo(bx0 - s * 0.1, by0 + s * 0.025); ctx.closePath(); ctx.fill();
      }
    }
  }
  if (air('leaves')) drawFallingLeaves(W, H, s);
  if (air('snow')) drawSnowfall(W, H, s);
  if (air('zebras') && !herd) drawZebras(W, H, s);
  if (air('tumbleweed')) drawTumbleweed(W, H, s);
  if (air('ash')) drawAsh(W, H, s);
  if (air('embers')) drawEmbers(s);
  ctx.restore();
}

function draw() {
  const s = CS;
  if (!bgCanvas) buildBackground();
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);
  ctx.clearRect(-20, -20, cols * s + 40, rows * s + 40);

  // Ground
  ctx.drawImage(bgCanvas, 0, 0, cols * s, rows * s);
  drawWaterShine();
  // Faint grid in build mode (stronger in the editor)
  if (mode === 'build' || mode === 'edit') {
    ctx.strokeStyle = mode === 'edit' ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < cols; x++) { ctx.moveTo(x * s + 0.5, 0); ctx.lineTo(x * s + 0.5, rows * s); }
    for (let y = 1; y < rows; y++) { ctx.moveTo(0, y * s + 0.5); ctx.lineTo(cols * s, y * s + 0.5); }
    ctx.stroke();
  }
  if (herd) drawTrail();
  // Track
  for (const c of cells) {
    const px = c.x * s, py = c.y * s;
    if (c.fixed) blitTrack(connections(c.fixed), 'fixed', px, py);
    const idx = c.y * cols + c.x;
    const p = placed.get(idx);
    const collapsed = run && run.ended && run.bridge && run.bridge.idx === idx;
    const fell = p && p.type === 'stoneBridge' && run && run.stones.find((q) => q.idx === idx && run.t >= q.t);
    if (fell) drawRubble(px, py, p.o % 2 === 1, run.t - fell.t);
    else if (p && collapsed) drawDebris(px, py, p.type);
    else if (p && isSwitchPiece(p.type)) drawPlacedSwitch(p, px, py, idx);
    else if (p) blitTrack(connections(p), 'player', px, py, isBridge(p.type) ? p.type : null);
    if (p && p.type === 'signal') drawSignalPost(ctx, px, py, s, p.o, !!run && run.trains.some((tr) => { const w = waitingAt(tr, run.t); return w && w.x === c.x && w.y === c.y; }));
    if (c.cargo) drawCargo(c, px, py);
    if (c.stop) drawStop(c, px, py);
    if (c.ramp) drawRampAt(ctx, px, py, s, c.rampUp ?? N, showWeight, (side) => lowBeside(c, side));
    if (c.gate) drawGate(c, px, py);
    if (c.lever) drawLever(c, px, py);
    if (c.station) drawStation(c, px, py);
    if (c.sw) drawSwitch(c, px, py);
    if (c.portal) drawPortalBase(c, px, py);
  }
  for (const c of cells) if (c.station) drawStationArrows(c);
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
      const ok = leftCount(selected) > 0 && fitsTerrain(selected, c);
      ctx.globalAlpha = 0.55;
      blitTrack(connections({ type: selected, o: ghostO[selected] }), ok ? 'player' : 'bad', px, py, ok && isBridge(selected) ? selected : null);
      if (selected === 'signal') drawSignalPost(ctx, px, py, s, ghostO[selected], false);
      if (isSwitchPiece(selected)) drawSwitchArrow(ctx, px, py, s, pieceSwitch({ type: selected, o: ghostO[selected] }).a);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ok ? 'rgba(255,255,255,.85)' : 'rgba(231,76,60,.9)'; ctx.lineWidth = 2;
      ctx.strokeRect(px + 2, py + 2, s - 4, s - 4);
    }
  }
  if (mode === 'edit' && hover) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.strokeRect(hover.x * s + 2, hover.y * s + 2, s - 4, s - 4);
  }
  if (errorFlash && cells[errorFlash.idx]) {
    const c = cells[errorFlash.idx];
    ctx.fillStyle = `rgba(231,76,60,${errorFlash.t})`;
    ctx.fillRect(c.x * s, c.y * s, s, s);
  }
  // Train, then everything that is taller than the train
  drawTrains();
  if (herd) drawHerd();
  for (const c of cells) if (c.station) drawDepartureClock(c);
  for (const c of cells) {
    if (c.portal) drawPortalHill(c, c.x * s, c.y * s);
    if (c.terrain === 'tree') drawTreeTop(c, c.x * s, c.y * s);
    if (c.terrain === 'tower') drawWaterTower(c, c.x * s, c.y * s);
  }
  if (mode !== 'edit') drawAmbient();
  drawWeightBadge();
  drawWaterBadges();
  // Crash marker
  if (run && run.ended && run.trains.some((tr) => tr.crash)) drawCrashStar(run.at.x * s, run.at.y * s, run.endT);
  // Particles
  for (const p of particles) {
    const a = Math.max(0, p.life / p.max);
    if (p.kind === 'smoke') {
      drawPuff(ctx, p.x * s, p.y * s, p.r * s * 1.3, a, p.rgb);
    } else if (p.kind === 'steam') {
      drawPuff(ctx, p.x * s, p.y * s, p.r * s * 1.3, a * 0.9);
    } else if (p.kind === 'label') {
      ctx.globalAlpha = Math.min(1, a * 2);
      ctx.font = `bold ${Math.round(s * 0.3)}px "Trebuchet MS", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.strokeText(p.text, p.x * s, p.y * s);
      ctx.fillStyle = p.color; ctx.fillText(p.text, p.x * s, p.y * s);
      ctx.globalAlpha = 1;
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

// A puff of smoke; rgb = [r, g, b] colour (white when missing)
function drawPuff(g, x, y, r, a, rgb = [255, 255, 255]) {
  const [cr, cg, cb] = rgb;
  const mid = cr > 240 && cg > 240 && cb > 240 ? [220, 225, 230] : rgb; // white smoke gets a grey edge
  const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  gr.addColorStop(0, `rgba(${Math.round((cr + 255) / 2)},${Math.round((cg + 255) / 2)},${Math.round((cb + 255) / 2)},${a * 0.9})`);
  gr.addColorStop(0.6, `rgba(${mid[0]},${mid[1]},${mid[2]},${a * 0.6})`);
  gr.addColorStop(1, `rgba(${mid[0]},${mid[1]},${mid[2]},0)`);
  g.fillStyle = gr;
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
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
// Shareable link to one level: index.html?level=39 (number) or ?level=labyrinten (id, never
// shifts when levels are reordered). Opens that level even if it is still locked.
const linked = new URLSearchParams(location.search).get('level');
const linkedIndex = linked === null ? -1 :
  /^\d+$/.test(linked) ? +linked - 1 : LEVELS.findIndex((lv) => lv.id === linked.toLowerCase());
if (linkedIndex >= 0 && linkedIndex < LEVELS.length) loadLevel(linkedIndex);
else showScreen('levels');
requestAnimationFrame(frame);
