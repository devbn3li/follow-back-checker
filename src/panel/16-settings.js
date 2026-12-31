// --- settings, follow dates, the health notice and report, backup and restore
function toggleSettings() { ui.settings.hidden = !ui.settings.hidden; }
function setReminder(on) {
  const app = hostApp();
  if (!app || typeof app.setReminder !== 'function') return;
  try { app.setReminder(!!on); } catch (e) { /* older app build */ }
}
const fmtD = (ms) => new Date(ms).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });
const SINCE_LIST = { notback: 'following', mutual: 'following', protected: 'following', fans: 'followers' };
// One line under the name: since when you follow this account (or it follows you), and for how long.
function sinceNode(u) {
  const list = SINCE_LIST[state.tab];
  if (!list) return null;
  const s = sinceOf(state.dates, list, u);
  if (!s) return null;
  if (s.before) return h('div', { class: 'since', title: t('sinceApprox') }, t('sinceBefore', { d: fmtD(s.at) }));
  const days = Math.max(0, Math.round((Date.now() - s.at) / 86400000));
  const d = s.exact && days === 0 ? fmtDT(s.at) : fmtD(s.at); // an exact date from today reads as a time
  return h('div', { class: 'since', title: t(s.exact ? 'sinceExact' : 'sinceApprox') }, t(list === 'followers' ? 'sinceFollowsYou' : 'sinceFollowing', { d, n: num(days) }) + (s.exact ? ' · ' + t('exactTag') : ''));
}
function updateDatesStatus() {
  const d = state.dates;
  if (!d || !d.importedAt) { ui.datesStatus.textContent = t('datesNone'); return; }
  const exact = (m) => Object.values(m || {}).filter((e) => e && e.x).length;
  ui.datesStatus.textContent = t('datesStatus', { d: fmtD(d.importedAt), a: num(exact(d.following)), b: num(exact(d.followers)) });
}
// Keeps the follow dates in step with the history. at: the check's date, the floor when there was none before.
function noteDates(events, at) {
  if (!state.dates) state.dates = emptyDates(at || Date.now());
  state.dates = applyDateEvents(state.dates, events);
  updateDatesStatus();
}
// --- the health notice, the test and the report
const ISSUES = 'https://github.com/devbn3li/follow-back-checker/issues/new';
const partNames = (parts) => parts.map((k) => t('part_' + k)).join(lang === 'ar' ? '، ' : ', ');
function drawHealth() {
  const bad = brokenParts(health);
  ui.health.hidden = !bad.length || health.hide === bad.join();
  if (bad.length) ui.healthText.textContent = t('healthBad', { what: partNames(bad) });
}
// After each piece of work: saves what was learned, and looks for an update when something newly stopped working.
function showHealth() {
  if (health === healthSaved) { drawHealth(); return; }
  const before = brokenParts(healthSaved), news = brokenParts(health).some((k) => !before.includes(k));
  healthSaved = health;
  storageSet({ [HEALTH_KEY]: health });
  drawHealth();
  if (news) { state.upd = Object.assign({}, state.upd, { at: 0 }); checkForUpdate(); }
}
function openReport() {
  ui.reportText.value = healthReport(health, { host: RUNTIME, ua: navigator.userAgent }, Date.now());
  ui.report.hidden = false;
  ui.settings.hidden = true; // both together do not fit a phone
}
// Four reads, the same a check makes. Nothing is followed, unfollowed or saved but the outcome.
function testAccess() {
  if (!state.uid) { toast(t('statusLogin')); return; }
  const say = (text) => { ui.testStatus.textContent = text; ui.testStatus.hidden = false; };
  return withWork(async () => {
    const uid = state.uid, bad = [];
    let someone = '', totals = {};
    ui.testBtn.disabled = true;
    say(t('testRunning'));
    try {
      const list = async (kind) => { const j = await igGet(API[kind](uid, '', 12), ASK[kind]); const r = j.users.map(normalizeUser).find((x) => x && x.id); if (r) someone = r.id; else if (totals[kind] >= 5) { noteHealth(kind, 'empty', true, { status: 200 }); throw new Changed(); } };
      const steps = [['account', async () => { const j = await igGet(API.info(uid), ASK.me); totals = { following: j.user.following_count, followers: j.user.follower_count }; }], ['following', () => list('following')], ['followers', () => list('followers')],
        ['relationship', () => (someone ? igGet(API.friendship(someone), ASK.relKnown) : null)]];
      for (const [part, run] of steps) {
        try { await run(); } catch (e) {
          if (e instanceof RateLimited || e instanceof AuthError) throw e;
          bad.push(part);
        }
        await sleep(PACE.minDelayMs);
      }
      say(bad.length ? t('testBad', { what: partNames(bad) }) : t('testOk'));
    } catch (e) { say(e && e.message ? e.message : t('errGeneric')); }
    finally { ui.testBtn.disabled = false; }
  });
}
// App builds before 1.0.26 ignore file inputs, so say that instead of doing nothing.
function pickFile(input) {
  const app = hostApp();
  if (app && typeof app.canPickFiles !== 'function') { toast(t('needUpdate')); return; }
  input.click();
}
// --- backup and restore: everything stored for this account, plus the language, the speed and the automatic check.
async function saveBackup() {
  const uid = state.uid;
  if (!uid) { toast(t('statusLogin')); return; }
  const r = await storageGet(accountKeys(uid));
  if (state.uid !== uid) return;
  if (!r[acctStoreKey(uid)]) { toast(t(state.snap ? 'backupFailed' : 'emptyClick')); return; }
  const now = Date.now(), me = state.snap && state.snap.me ? state.snap.me : '';
  const text = buildBackup({ version: SCRIPT_VERSION, at: now, uid, me, data: {
    acct: r[acctStoreKey(uid)], hist: r[histStoreKey(uid)], done: r[doneStoreKey(uid)], white: r[whiteStoreKey(uid)], log: r[logStoreKey(uid)],
    pending: r[pendStoreKey(uid)], dates: r[datesStoreKey(uid)], actions: r[actStoreKey(uid)], counts: r[COUNTS_KEY],
    prefs: { lang, speed: state.speed, autoCheck: state.autoCheck },
  } });
  downloadText('follow-check-backup-' + (me ? me + '-' : '') + new Date(now).toISOString().slice(0, 10) + '.json', 'application/json', text);
}
async function restoreBackup() {
  const f = ui.backupFile.files && ui.backupFile.files[0];
  ui.backupFile.value = '';
  if (!f) return;
  const uid = state.uid;
  if (!uid) { toast(t('statusLogin')); return; }
  let b;
  try { b = parseBackup(await f.text(), uid, Date.now()); } catch (e) { b = { ok: false, why: 'bad' }; }
  if (!b.ok) { toast(t(b.why === 'other' ? 'restoreOther' : b.why === 'newer' ? 'restoreNewer' : 'restoreBad')); return; }
  const d = b.data, last = d.acct && d.acct.last;
  const vars = { when: b.at ? fmtDT(b.at) : '?', a: num(last ? last.following.length : 0), b: num(last ? last.followers.length : 0), p: num(Object.keys(d.white).length), e: num(d.hist ? d.hist.events.length : 0) };
  if (!await askConfirm('restoreTitle', 'restoreText', 'restoreOk', vars) || state.uid !== uid) return;
  await withWork(async () => {
    const actions = mergeActions(state.actions, d.actions, Date.now()); // a restore must not win back quota
    const counts = mergeCounts(state.counts, d.counts);
    state.snap = null; state.prev = null; state.hist = null; state.dates = null; state.lists = null;
    const stored = {
      [acctStoreKey(uid)]: d.acct, [histStoreKey(uid)]: d.hist, [doneStoreKey(uid)]: d.done, [whiteStoreKey(uid)]: d.white, [logStoreKey(uid)]: d.log,
      [pendStoreKey(uid)]: d.pending, [datesStoreKey(uid)]: d.dates, [actStoreKey(uid)]: actions, [COUNTS_KEY]: counts,
      [batchStoreKey(uid)]: null, [seenStoreKey(uid)]: Date.now(),
    };
    await storageSet(stored);
    adoptStored(uid, stored);
    if (d.prefs.speed) { state.speed = d.prefs.speed; ui.speedSel.value = state.speed; }
    if (typeof d.prefs.autoCheck === 'boolean') { state.autoCheck = d.prefs.autoCheck; ui.autoCheck.checked = state.autoCheck; }
    if (d.prefs.lang) lang = d.prefs.lang;
    saveUi();
    relabel();
    state.tab = 'notback';
    applySnapshot();
    toast(t('toastRestored'));
  });
}
function importDatesFile() {
  const f = ui.datesFile.files && ui.datesFile.files[0];
  ui.datesFile.value = '';
  if (f && state.uid) withWork(() => readDatesFile(f));
}
async function readDatesFile(f) {
  try {
    let files;
    const head = new Uint8Array(await f.slice(0, 2).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b) {
      if (typeof DecompressionStream !== 'function') { toast(t('toastZipOld')); return; }
      files = await zipReadFile(f);
      if (!files) { toast(t('toastDatesNone')); return; }
    } else {
      files = [{ name: f.name, text: await f.text() }];
    }
    let a = 0, b = 0, unknown = false;
    for (const file of files) {
      const rows = parsePending(file.text);
      if (!rows.length) continue;
      const kind = guessListKind(file.name, rows, state.snap);
      if (!kind) { unknown = true; continue; }
      const res = importDates(state.dates || emptyDates(state.snap ? state.snap.at : 0), rows, kind, Date.now());
      state.dates = res.dates;
      if (kind === 'followers') b += res.added; else a += res.added;
    }
    if (!a && !b) { toast(t(unknown ? 'toastDatesWhich' : 'toastDatesNone')); return; }
    await storageSet({ [datesStoreKey(state.uid)]: state.dates });
    updateDatesStatus();
    renderList();
    toast(t('toastDates', { a: num(a), b: num(b) }));
  } catch (e) {
    toast(t('toastDatesNone'));
  }
}
