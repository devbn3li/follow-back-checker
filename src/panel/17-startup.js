// --- the automatic check, the update notice and the start

// The check that starts by itself: once per page load and account, a few seconds after the panel is ready.
const autoRan = new Set();
async function maybeAutoCheck() {
  await prefsReady;
  const uid = state.uid;
  if (!uid || uid !== cookie('ds_user_id')) return;
  const due = shouldAutoCheck({ enabled: state.autoCheck, lastAt: state.snap ? state.snap.at : 0, now: Date.now(), running: state.running || !!state.batch, cooldownUntil: state.cooldownUntil, maxAgeMs: AUTO.maxAgeMs, ranAlready: autoRan.has(uid) });
  if (!due) return;
  autoRan.add(uid);
  await sleep(AUTO.delayMs);
  if (state.uid !== uid || state.running) return;
  startCheck(true);
}
// The latest release: the app keeps a copy (its own request), the extension asks its background script.
// Instagram's page rules block that request from the page itself, so the userscript and bookmarklet skip it.
function fetchRelease() {
  if (RUNTIME === 'android') {
    const app = hostApp();
    if (!app || typeof app.latestRelease !== 'function') return Promise.resolve(null);
    try { const text = app.latestRelease(); return Promise.resolve(text ? JSON.parse(text) : null); } catch (e) { return Promise.resolve(null); }
  }
  if (RUNTIME === 'extension') {
    return new Promise((resolve) => {
      try { chrome.runtime.sendMessage({ type: 'fbc-release' }, (r) => { void chrome.runtime.lastError; resolve(r && r.ok ? r.release : null); }); } catch (e) { resolve(null); }
    });
  }
  return Promise.resolve(null);
}
function appVersion() {
  const app = hostApp();
  if (!app || typeof app.appVersion !== 'function') return '';
  try { return String(app.appVersion() || ''); } catch (e) { return ''; }
}
async function checkForUpdate() {
  if (RUNTIME !== 'android' && RUNTIME !== 'extension') return;
  const now = Date.now();
  if (RUNTIME === 'extension' && now - state.upd.at < UPDATE.everyMs) { showUpdate(); return; }
  const raw = await fetchRelease();
  const rel = raw ? parseRelease(raw, { host: RUNTIME, script: SCRIPT_VERSION, app: appVersion() }) : null;
  state.upd = { at: now, seen: state.upd.seen, rel: rel || (RUNTIME === 'android' ? null : state.upd.rel) };
  saveUi();
  showUpdate();
}
function showUpdate() {
  const rel = state.upd && state.upd.rel;
  const show = !!(rel && rel.newer && rel.get && state.upd.seen !== rel.tag);
  ui.update.hidden = !show;
  if (show) ui.updText.textContent = t('updNew', { v: rel.version });
}
function openUpdate() {
  const rel = state.upd && state.upd.rel;
  if (rel && rel.get) openLink(rel.get);
}
function openLink(url) {
  const app = hostApp();
  if (app && typeof app.openExternal === 'function') { try { if (app.openExternal(url)) return; } catch (e) { /* fall through */ } }
  const a = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' });
  root.append(a);
  a.click();
  a.remove();
}
function dismissUpdate() {
  const rel = state.upd && state.upd.rel;
  state.upd = Object.assign({}, state.upd, { seen: rel ? rel.tag : state.upd.seen });
  saveUi();
  ui.update.hidden = true;
}

// --- boot
if (HOST === 'android') hideAppPrompts();
build();
mount();
setInterval(mount, 3000); // Instagram re-renders a lot; keep the host attached
loadHealth();
loadAccount(cookie('ds_user_id'));
setInterval(watchAccount, 1000);
watchProfile();
setInterval(watchProfile, 500); // Instagram navigates without reloading, so poll the URL
window.__fbcToggle = () => toggle(true);
try {
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.type === 'fbc-toggle') { toggle(); sendResponse({ ok: true }); }
    });
  }
} catch (e) { /* not running as an extension */ }
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!ui.lightbox.hidden) { closeLightbox(); return; }
  if (state.open && !ui.menu.hidden) { openMenu(false); ui.moreBtn.focus(); return; }
  if (state.open) toggle(false);
}, true);
