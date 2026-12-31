// --- running a check, and loading, saving and following the logged-in account

// auto: started by the panel itself (see maybeAutoCheck); the button at the bottom then carries the result.
async function startCheck(auto) {
  if (state.running) return;
  const uid = cookie('ds_user_id');
  if (uid !== state.uid) await loadAccount(uid);
  await withWork(() => checkNow(uid, auto), auto);
}
async function checkNow(uid, auto) {
  // Another tab may have finished a check while this one was getting ready.
  if (auto && state.snap && Date.now() - state.snap.at < AUTO.maxAgeMs) return;
  state.running = true;
  state.ctl = { cancelled: false };
  ui.check.disabled = true;
  ui.cancel.hidden = false;
  ui.error.hidden = true;
  if (auto) ui.fab.textContent = t('fabChecking');
  showProgress({ phase: 'info' });
  try {
    const snap = await runCheck(state.ctl, showProgress, state.snap);
    if (state.uid !== uid || snap.uid !== uid) throw new Cancelled(); // the account changed mid-check; never mix results
    snap.me = carryMe(snap, state.snap); // the account-info request can be throttled; keep the name we already know
    const renames = renamesBetween(state.snap, snap);
    const before = renameSnap(state.snap, renames);
    if (renames.size) followRenames(renames);
    const knownEvents = state.hist && Array.isArray(state.hist.events) ? state.hist.events : [];
    const events = eventsFrom(diff(before, snap), snap.at, goneSet(knownEvents)).concat(renameEvents(renames, snap, snap.at));
    state.hist = appendHistory(state.hist, pointFrom(snap), events, HIST_CAPS);
    state.prev = before;
    state.snap = snap;
    noteDates(events, snap.at);
    await storageSet({ [acctStoreKey(uid)]: { last: snap, prev: slimSnap(state.prev) }, [histStoreKey(uid)]: state.hist, [datesStoreKey(uid)]: state.dates });
    updateBadge();
    state.tab = 'notback';
    applySnapshot();
    toast(t('toastChecked', { a: num(snap.following.length), b: num(snap.followers.length) }));
    const app = hostApp();
    if (app && typeof app.noteCheck === 'function') { try { app.noteCheck(snap.at); } catch (e) { /* older app build */ } }
    if (auto) ui.fab.textContent = t('fabResult', { g: num(events.filter((e) => e.type === 'gained').length), l: num(events.filter((e) => e.type === 'lost').length) });
  } catch (e) {
    if (auto) ui.fab.textContent = t('fab');
    if (e instanceof Cancelled) toast(t('toastCancelled'));
    else showError(e && e.message ? e.message : t('errGeneric'));
  } finally {
    state.running = false;
    state.ctl = null;
    ui.check.disabled = false;
    ui.cancel.hidden = true;
    ui.progress.hidden = true;
  }
}
// Moves everything kept under an old username to the new one. The history and the dates are saved by the check.
function followRenames(map) {
  const uid = state.uid;
  if (state.hist) state.hist = { points: state.hist.points, events: renameRows(state.hist.events, map) };
  if (state.dates) state.dates = Object.assign({}, state.dates, { following: renameKeys(state.dates.following, map), followers: renameKeys(state.dates.followers, map) });
  state.white = renameKeys(state.white, map);
  state.done = renameKeys(state.done, map);
  state.counts = renameKeys(state.counts, map);
  state.log = renameRows(state.log, map);
  state.pending = renameRows(state.pending, map);
  state.picked = new Set([...state.picked].map((u) => map.get(u) || u));
  if (state.queue) state.queue = { us: state.queue.us.map((u) => map.get(u) || u), at: state.queue.at };
  storageSet({ [batchStoreKey(uid)]: state.queue, [whiteStoreKey(uid)]: state.white, [doneStoreKey(uid)]: state.done, [logStoreKey(uid)]: state.log, [pendStoreKey(uid)]: state.pending, [COUNTS_KEY]: state.counts });
}
function cancelCheck() { if (state.ctl) state.ctl.cancelled = true; }

// Version 1.0.0 kept a single account under "fbc" / "fbcDone". Hand that data to the logged-in
// account only when the snapshot's username matches it (one small request), then drop the old keys.
async function migrateLegacy(uid, legacy, legacyDone) {
  const last = legacy && isSnap(legacy.last) ? legacy.last : null;
  if (!last) { await storageRemove(['fbc', 'fbcDone']); return null; }
  let mine = !last.me; // no username recorded: best effort, assume it was this account
  if (!mine) {
    try {
      const info = await igGet(API.info(uid));
      const name = info && info.user && typeof info.user.username === 'string' ? info.user.username.toLowerCase() : '';
      if (!name) return null; // could not verify now, try again next time
      mine = name === last.me.toLowerCase();
    } catch (e) { return null; }
  }
  if (!mine) return null; // belongs to another account; it can claim the data when it logs in
  const acct = { last, prev: isSnap(legacy.prev) ? legacy.prev : null };
  const done = legacyDone && typeof legacyDone === 'object' ? legacyDone : {};
  await storageSet({ [acctStoreKey(uid)]: acct, [doneStoreKey(uid)]: done });
  await storageRemove(['fbc', 'fbcDone']);
  return { acct, done };
}
let loadSeq = 0;
async function loadAccount(uid) {
  const seq = ++loadSeq;
  state.uid = uid;
  state.snap = null; state.prev = null; state.done = {}; state.white = {}; state.actions = freshActions(); state.lists = null; state.hist = null; state.log = []; state.pending = []; state.dates = null; state.queue = null; state.seenAt = 0; state.selecting = false; state.picked.clear();
  state.tab = 'notback';
  updateProtectedBtn();
  updateSideBtns();
  applySnapshot();
  if (!uid) { updateBadge(); return; }
  const r = await storageGet(accountKeys(uid).concat(['fbc', 'fbcDone']));
  if (seq !== loadSeq) return; // another account took over while loading
  if (!r[acctStoreKey(uid)] && r.fbc && typeof r.fbc === 'object') {
    const m = await migrateLegacy(uid, r.fbc, r.fbcDone);
    if (seq !== loadSeq) return;
    if (m) { r[acctStoreKey(uid)] = m.acct; r[doneStoreKey(uid)] = m.done; }
  }
  adoptStored(uid, r);
  applySnapshot();
  maybeAutoCheck();
}
// The two things a tab may save while another one works: the protected accounts and the ticks.
function adoptMarks(uid, r) {
  const done = r[doneStoreKey(uid)], white = r[whiteStoreKey(uid)];
  state.done = done && typeof done === 'object' ? done : {};
  state.white = white && typeof white === 'object' && !Array.isArray(white) ? white : {};
  updateProtectedBtn();
}
// Puts what storage holds for the account into memory.
function adoptStored(uid, r) {
  const acct = r[acctStoreKey(uid)];
  adoptMarks(uid, r);
  state.snap = acct && isSnap(acct.last) ? acct.last : null;
  state.prev = acct && isSnap(acct.prev) ? acct.prev : null;
  const act = r[actStoreKey(uid)];
  state.actions = act && typeof act === 'object' && Array.isArray(act.times) ? { times: act.times, pausedUntil: Number(act.pausedUntil) || 0, warned: !!act.warned } : freshActions();
  state.counts = pruneCounts(mergeCounts(state.counts, r[COUNTS_KEY]), Date.now(), COUNTS.cap, COUNTS.ttlMs);
  const rawLog = r[logStoreKey(uid)];
  state.log = Array.isArray(rawLog) ? rawLog.filter((e) => e && typeof e.at === 'number' && typeof e.u === 'string').slice(-LOG_CAP) : [];
  state.pending = mergePending([], Array.isArray(r[pendStoreKey(uid)]) ? r[pendStoreKey(uid)] : [], Date.now()).pending;
  updateSideBtns();
  const hist = r[histStoreKey(uid)];
  if (hist && Array.isArray(hist.points) && Array.isArray(hist.events)) {
    // Older histories recorded a deactivation as "unfollowed you" plus "you unfollowed"; fold those once.
    const fixed = reclassifyEvents(hist.events);
    if (fixed !== hist.events) { hist.events = fixed; storageSet({ [histStoreKey(uid)]: hist }); }
    state.hist = hist;
  } else if (state.snap) {
    // First run with history: seed it from the two snapshots kept so far, so nothing is lost.
    let seeded = { points: [], events: [] };
    if (state.prev) seeded = appendHistory(seeded, pointFrom(state.prev), [], HIST_CAPS);
    seeded = appendHistory(seeded, pointFrom(state.snap), eventsFrom(diff(state.prev, state.snap), state.snap.at), HIST_CAPS);
    state.hist = seeded;
    storageSet({ [histStoreKey(uid)]: seeded });
  }
  const dates = r[datesStoreKey(uid)];
  if (dates && typeof dates === 'object' && dates.following && dates.followers) state.dates = dates;
  else if (state.hist && state.hist.points.length) {
    // First time with dates: read the whole history once, the first check being the floor.
    state.dates = applyDateEvents(emptyDates(state.hist.points[0].at), state.hist.events);
    storageSet({ [datesStoreKey(uid)]: state.dates });
  }
  updateDatesStatus();
  const q = r[batchStoreKey(uid)];
  state.queue = q && Array.isArray(q.us) ? q : null;
  state.seenAt = Math.max(state.seenAt, Number(r[seenStoreKey(uid)]) || 0);
  if (!state.seenAt) markSeen(); // the first time: what happened before is not news
  updateBadge();
}
// Reads the account again because another tab may have saved it. Redraws nothing; showStored() does.
async function refreshAccount(marksOnly) {
  const uid = state.uid;
  if (!uid) return;
  let seq, r;
  do {
    seq = writeSeq;
    r = await storageGet(accountKeys(uid));
    if (state.uid !== uid) return;
  } while (seq !== writeSeq);
  if (!r[acctStoreKey(uid)] && state.snap) return; // storage did not answer; keep what is here
  if (marksOnly) { adoptMarks(uid, r); return; }
  adoptStored(uid, r);
  if (state.snap) state.lists = derive(new Map(state.snap.following.map((x) => [x.u, x])), new Map(state.snap.followers.map((x) => [x.u, x])));
  refreshFlags();
}
// A closed panel is only marked, and redrawn when it opens.
function showStored() { if (state.open) applySnapshot(); else state.stale = true; }
async function loadHealth() {
  const r = await storageGet([HEALTH_KEY]);
  if (health !== healthSaved) return; // this tab learned something meanwhile and will save it
  health = healthSaved = healthFrom(r[HEALTH_KEY], SCRIPT_VERSION);
  drawHealth();
}
// Another tab saved something. Several saves come together, so they are answered once.
const changed = new Set();
let changedTimer = 0;
if (tabs) tabs.onmessage = (e) => {
  const keys = e && e.data && Array.isArray(e.data.keys) ? e.data.keys : [];
  for (const k of keys) if (typeof k === 'string') changed.add(k);
  clearTimeout(changedTimer);
  changedTimer = setTimeout(async () => {
    const got = new Set(changed);
    changed.clear();
    if (got.has(HEALTH_KEY)) await loadHealth();
    if (got.has(UI_KEY)) { const r = await storageGet([UI_KEY]); if (r[UI_KEY]) applyPrefs(r[UI_KEY]); }
    if (!state.uid || !accountKeys(state.uid).some((k) => got.has(k))) return;
    await refreshAccount(working); // while this tab works, only it writes the rest
    if (!working) showStored();
  }, 200);
};
// Instagram can switch accounts without a reload, so follow the login cookie.
function watchAccount() {
  const uid = cookie('ds_user_id');
  if (uid === state.uid) return;
  if (state.running) cancelCheck();
  relCache.clear();
  relSeq++;
  relPath = '';
  ui.rel.hidden = true;
  loadAccount(uid);
}
