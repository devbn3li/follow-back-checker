// --- the panel element, the shared state, its width and the floating button
const host = document.createElement('div');
host.id = 'fbc-host';
if (MOBILE) host.classList.add('mobile');
const root = host.attachShadow({ mode: 'open' });
let styled = false;
try {
  if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    styled = true;
  }
} catch (e) { styled = false; }
if (!styled) { const st = document.createElement('style'); st.textContent = CSS; root.appendChild(st); }
function mount() {
  const parent = document.body || document.documentElement;
  if (parent && !host.isConnected) parent.appendChild(host);
}

const TABS = {
  notback: { label: 'tileNotback', title: 'titleNotback', empty: 'emptyNotback' },
  fans: { label: 'tileFans', title: 'titleFans', empty: 'emptyFans' },
  mutual: { label: 'tileMutual', title: 'titleMutual', empty: 'emptyMutual' },
  changes: { label: 'tileHistory', title: 'titleHistory', empty: '' },
};
const freshActions = () => ({ times: [], pausedUntil: 0, warned: false });
const state = { uid: '', snap: null, prev: null, done: {}, white: {}, actions: freshActions(), lists: null, hist: null, log: [], pending: [], counts: {}, countsRun: null, sort: 'name', left: new Map(), loops: new Map(), react: new Map(), onlyLeft: false, evFilter: 'all', kind: 'all', showProtected: false, tab: 'notback', q: '', hideDone: false, running: false, ctl: null, open: false, width: 640, cooldownUntil: 0, countsPausedUntil: 0, dates: null, queue: null, seenAt: 0, filtersOpen: false, back: 'notback', selecting: false, picked: new Set(), stale: false, autoCheck: false, speed: 'safe', showFab: true, fabPos: null, batch: null, upd: { at: 0, seen: '', rel: null } };
const live = { following: 0, followers: 0 };
const ui = {};
// Small preferences, remembered across visits: language, panel width, and the pause after Instagram asks us to slow down.
const UI_KEY = 'fbc.ui';
function saveUi() { storageSet({ [UI_KEY]: { lang, width: state.width, cooldownUntil: state.cooldownUntil, countsPausedUntil: state.countsPausedUntil, autoCheck: state.autoCheck, speed: state.speed, showFab: state.showFab, fabPos: state.fabPos, upd: state.upd } }); }
let prefsLoaded;
const prefsReady = new Promise((resolve) => { prefsLoaded = resolve; }); // the automatic check waits for the settings
const WIDTH = { def: 640, min: 380, max: 1100, narrowBelow: 560 };
function applyWidth(w) {
  const cap = Math.min(WIDTH.max, window.innerWidth || WIDTH.max);
  w = Math.round(Math.max(WIDTH.min, Math.min(cap, Number(w) || WIDTH.def)));
  if (MOBILE) w = window.innerWidth || w;
  ui.drawer.style.width = w + 'px';
  ui.drawer.classList.toggle('narrow', w < WIDTH.narrowBelow);
  return w;
}
function wireResize() {
  let drag = null;
  const end = (e) => {
    if (!drag) return;
    drag = null;
    ui.drawer.classList.remove('dragging');
    try { ui.grip.releasePointerCapture(e.pointerId); } catch (e2) { /* ignore */ }
    saveUi();
    rerenderChart();
  };
  ui.grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, w: ui.drawer.getBoundingClientRect().width };
    ui.drawer.classList.add('dragging');
    try { ui.grip.setPointerCapture(e.pointerId); } catch (e2) { /* ignore */ }
    e.preventDefault();
  });
  ui.grip.addEventListener('pointermove', (e) => { if (drag) state.width = applyWidth(drag.w + (drag.x - e.clientX)); });
  ui.grip.addEventListener('pointerup', end);
  ui.grip.addEventListener('pointercancel', end);
  ui.grip.addEventListener('dblclick', () => { state.width = applyWidth(WIDTH.def); saveUi(); rerenderChart(); });
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    state.width = applyWidth(state.width);
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(rerenderChart, 150);
  });
}
// The Follow check button: hidden by a setting in the extension, and placed wherever it was dragged to.
// The stack keeps its bottom edge, so the profile pill grows upwards, and hangs from the nearer side.
function applyFab() {
  ui.fab.hidden = RUNTIME === 'extension' && !state.showFab;
  placeFab();
}
function placeFab() {
  const s = ui.fabwrap.style;
  const p = state.fabPos;
  if (!p) { s.left = s.right = s.bottom = s.justifyItems = ''; return; }
  const r = ui.fab.getBoundingClientRect();
  const x = Math.round(Math.max(0, Math.min((window.innerWidth || 0) - (r.width || 120), p.x)));
  const b = Math.round(Math.max(0, Math.min((window.innerHeight || 0) - (r.height || 40), p.b)));
  s.left = p.side === 'l' ? x + 'px' : 'auto';
  s.right = p.side === 'r' ? x + 'px' : 'auto';
  s.bottom = b + 'px';
  s.justifyItems = p.side === 'l' ? 'left' : 'right';
}
function wireFabDrag() {
  let drag = null;
  let moved = false; // a press that barely moves is a click
  const end = (e) => {
    if (!drag) return;
    drag = null;
    ui.fab.classList.remove('dragging');
    try { ui.fab.releasePointerCapture(e.pointerId); } catch (e2) { /* ignore */ }
    if (moved) saveUi();
  };
  ui.fab.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const r = ui.fab.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
    moved = false;
    try { ui.fab.setPointerCapture(e.pointerId); } catch (e2) { /* ignore */ }
  });
  ui.fab.addEventListener('pointermove', (e) => {
    if (!drag || (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6)) return;
    moved = true;
    ui.fab.classList.add('dragging');
    const left = e.clientX - drag.dx;
    const side = left + drag.w / 2 < window.innerWidth / 2 ? 'l' : 'r';
    state.fabPos = { side, x: Math.round(side === 'l' ? left : window.innerWidth - left - drag.w), b: Math.round(window.innerHeight - (e.clientY - drag.dy) - drag.h) };
    placeFab();
  });
  ui.fab.addEventListener('pointerup', end);
  ui.fab.addEventListener('pointercancel', end);
  ui.fab.addEventListener('click', () => {
    if (moved) { moved = false; return; }
    toggle();
  });
  window.addEventListener('resize', placeFab);
}
