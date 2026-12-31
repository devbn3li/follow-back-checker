// --- the menu, the filters, the pending list, dialogs, theme, toast and progress
function openMenu(on) {
  ui.menu.hidden = !on;
  ui.moreBtn.setAttribute('aria-expanded', String(on));
}
// How many filters hide or add rows in the list on screen; a folded filter must not go unnoticed.
function updateFilters() {
  const list = state.tab in TABS && state.tab !== 'changes';
  const on = [state.hideDone, state.showProtected && state.tab === 'notback', state.onlyLeft, state.kind !== 'all'].filter(Boolean).length;
  ui.filtersBtn.hidden = !list;
  ui.filtersBtn.textContent = on ? t('filtersOn', { n: num(on) }) : t('filters');
  ui.filtersBtn.classList.toggle('on', on > 0);
  ui.filtersBtn.setAttribute('aria-expanded', String(state.filtersOpen));
  ui.filters.hidden = !list || !state.filtersOpen;
  ui.filtersClear.hidden = !on;
}
function clearFilters() {
  state.hideDone = state.showProtected = state.onlyLeft = false;
  state.kind = 'all';
  ui.hideDone.checked = ui.showProtected.checked = ui.onlyLeft.checked = false;
  ui.kindFilter.value = 'all';
  renderList();
}
function updateProtectedBtn() { ui.protectedBtn.textContent = t('protectedBtn', { n: num(Object.keys(state.white).length) }); }
function updateSideBtns() {
  ui.pendingBtn.textContent = t('pendingBtn', { n: num(state.pending.length) });
  ui.logBtn.textContent = t('logBtn', { n: num(state.log.filter((e) => !e.undone).length) });
}
function savePending() { if (state.uid) storageSet({ [pendStoreKey(state.uid)]: state.pending }); updateSideBtns(); }
function addLog(type, r, undoOf) {
  const entry = { at: Date.now(), type, u: r.u, id: r.id || '', name: r.name || '', priv: !!r.priv, pic: r.pic || '' };
  if (undoOf) entry.undoOf = undoOf.at;
  state.log = appendLog(state.log, entry, LOG_CAP);
  if (undoOf) state.log = markUndone(state.log, undoOf.at, undoOf.u, entry.at);
  if (state.uid) storageSet({ [logStoreKey(state.uid)]: state.log });
  updateSideBtns();
}
function addPending(rows) {
  const m = mergePending(state.pending, rows, Date.now());
  state.pending = m.pending;
  savePending();
  return m.added;
}
function removePending(u) {
  state.pending = state.pending.filter((p) => p.u !== u);
  savePending();
}
// The export zip as downloaded, or one of its files. From the zip: the pending requests, and the
// recently unfollowed profiles as history events so the followed-again flag knows about them.
function importPendingFile() {
  const f = ui.pendFile.files && ui.pendFile.files[0];
  ui.pendFile.value = '';
  if (f) withWork(() => readPendingFile(f));
}
async function readPendingFile(f) {
  try {
    let text = '', unfollowedText = '';
    const head = new Uint8Array(await f.slice(0, 2).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b) {
      if (typeof DecompressionStream !== 'function') { toast(t('toastZipOld')); return; }
      const files = await zipReadFile(f, (entries) => [pickExportEntry(entries, 'pending_follow_requests'), pickExportEntry(entries, 'recently_unfollowed_profiles')].filter(Boolean));
      const pend = (files || []).find((x) => /pending_follow_requests/i.test(x.name));
      if (!pend) { toast(t('zipNoPending')); return; }
      text = pend.text;
      const unf = files.find((x) => /recently_unfollowed_profiles/i.test(x.name));
      if (unf) unfollowedText = unf.text;
    } else {
      text = await f.text();
    }
    const rows = parsePending(text);
    if (!rows.length) { toast(t('toastNothingToAdd')); return; }
    const added = addPending(rows);
    const unfollowed = unfollowedText ? importUnfollowed(parsePending(unfollowedText)) : 0;
    toast((added ? t('toastAdded', { n: num(added) }) : t('toastNothingToAdd')) + (unfollowed ? ' · ' + t('toastUnfollowedImported', { n: num(unfollowed) }) : ''));
    renderList();
  } catch (e) {
    toast(t('liveFailed', { r: e && e.message ? e.message : String(e) }));
  }
}
// "you unfollowed" events from the export that the history does not have yet.
function importUnfollowed(rows) {
  if (!rows.length || !state.uid) return 0;
  const hist = state.hist && Array.isArray(state.hist.events) ? state.hist : { points: [], events: [] };
  const have = new Set(hist.events.filter((e) => e.type === 'you_unfollowed').map((e) => e.u + ':' + e.at));
  const events = rows.filter((r) => r.ts && !have.has(r.u + ':' + r.ts)).map((r) => ({ at: r.ts, type: 'you_unfollowed', u: r.u, name: '', priv: false }));
  if (!events.length) return 0;
  state.hist = { points: hist.points, events: hist.events.concat(events).sort((a, b) => a.at - b.at).slice(-HIST_CAPS.events) };
  storageSet({ [histStoreKey(state.uid)]: state.hist });
  refreshFlags();
  applyTiles();
  return events.length;
}
// A yes/no box inside the panel (the viewer never shows window.confirm).
function askConfirm(titleKey, textKey, okKey, vars) {
  return new Promise((resolve) => {
    ui.modalTitle.textContent = t(titleKey, vars);
    ui.modalText.textContent = t(textKey, vars);
    ui.modalOk.textContent = t(okKey, vars);
    ui.modalCancel.textContent = t('cancel');
    ui.modal.hidden = false;
    const done = (v) => { ui.modal.hidden = true; ui.modalOk.onclick = null; ui.modalCancel.onclick = null; resolve(v); };
    ui.modalOk.onclick = () => done(true);
    ui.modalCancel.onclick = () => done(false);
  });
}
function setLang(l, silent) {
  lang = l;
  if (!silent) saveUi();
  relabel();
  applySnapshot();
  if (relUser) showRelFor(relUser);
}

function syncTheme() {
  let dark = null;
  try {
    for (const el of [document.body, document.documentElement]) {
      const bg = el && getComputedStyle(el).backgroundColor;
      const m = bg && bg.match(/[\d.]+/g);
      if (!m || m.length < 3) continue;
      if (m.length >= 4 && Number(m[3]) === 0) continue; // transparent, look further up
      const [r, g, b] = m.slice(0, 3).map(Number);
      dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
      break;
    }
  } catch (e) { dark = null; }
  if (dark === null) dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  host.setAttribute('data-theme', dark ? 'dark' : 'light');
}
function toggle(force) {
  const open = typeof force === 'boolean' ? force : !state.open;
  state.open = open;
  if (open) { syncTheme(); applyWidth(state.width); }
  if (open && state.stale) { state.stale = false; applySnapshot(); }
  if (open && !state.running) ui.fab.textContent = t('fab'); // the result shown after an automatic check has been seen
  ui.drawer.hidden = !open;
  ui.fabwrap.hidden = open;
  markSeen();
}
// The toolbar icon counts who unfollowed you since the panel was last open. Only the extension has one.
let badge = -1;
function updateBadge() {
  if (RUNTIME !== 'extension') return;
  const n = state.open || !state.uid || !state.hist ? 0 : unseenLost(state.hist.events, state.seenAt);
  if (n === badge) return;
  badge = n;
  storageSet({ [BADGE_KEY]: n });
}
function markSeen() {
  if (RUNTIME !== 'extension' || !state.uid) return;
  state.seenAt = Date.now();
  storageSet({ [seenStoreKey(state.uid)]: state.seenAt });
  updateBadge();
}
let toastTimer = 0;
function toast(msg) {
  ui.toast.textContent = msg;
  ui.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 2400);
}
function showError(msg) { ui.error.textContent = msg; ui.error.hidden = false; }
function showProgress(p) {
  ui.progress.hidden = false;
  let text;
  if (p.wait != null) text = t('progSlow', { s: p.wait });
  else if (p.phase === 'info') { text = t('progInfo'); live.following = 0; live.followers = 0; }
  else if (p.phase === 'verify') text = t('progVerify', { n: num(p.n), total: num(p.total) });
  else text = t('progFetch', { phase: t(p.phase === 'followers' ? 'phaseFollowers' : 'phaseFollowing'), n: num(p.n), of: p.total ? t('progOf', { total: num(p.total) }) : '' });
  ui.ptext.textContent = text;
  if (p.phase === 'following' || p.phase === 'followers') {
    live[p.phase] = p.n || 0;
    ui.ledger.textContent = t('ledgerLive', { nf: num(live.following), nw: num(live.followers) }); // counts up while the check runs
  }
  const frac = p.total ? Math.min(1, (p.n || 0) / p.total) : 0;
  let width = 0.02;
  if (p.phase === 'following') width = frac * 0.45;
  else if (p.phase === 'followers') width = 0.45 + frac * 0.45;
  else if (p.phase === 'verify') width = 0.9 + frac * 0.1;
  ui.pfill.style.width = Math.round(width * 100) + '%';
}
function setTile(k, value, sub, small) {
  ui.tile[k].value.textContent = value;
  ui.tile[k].value.classList.toggle('small', !!small);
  ui.tile[k].sub.textContent = sub;
}
