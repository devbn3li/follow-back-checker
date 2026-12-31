// --- automatic unfollow: the first N accounts of "don't follow you back" as shown (filters and sort
// included), one at a time at the chosen speed, each checked with Instagram right before, like a tap.
const fmtDur = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 90 ? t('durMin', { n: num(m) }) : t('durHours', { n: (m / 60).toFixed(1) }); };
function updateSpeedHint() {
  const key = { safe: 'speedHintSafe', medium: 'speedHintMedium', fast: 'speedHintFast' }[state.speed] || 'speedHintSafe';
  ui.speedHint.textContent = t(key);
}
function labelBatch() {
  const b = state.batch;
  ui.batchBtn.textContent = b ? t('batchStop', { a: num(b.done), b: num(b.total) }) : state.selecting ? t('batchPicked', { n: num(pickedRows().length) }) : t('batchStart');
  ui.batchCount.hidden = state.selecting && !b;
  ui.pickBtn.hidden = !!b;
  ui.pickAll.hidden = !!b || !state.selecting;
  ui.pickBtn.textContent = t(state.selecting ? 'pickCancel' : 'pickStart');
  ui.batchBtn.classList.toggle('arm', !!b);
  ui.batchCount.disabled = !!b;
}
// Accounts picked by hand; a search or a filter hides rows without dropping them.
const pickedRows = () => (state.lists ? sorted(state.lists.notback.filter((r) => state.picked.has(r.u) && r.id && !isProtected(r.u))) : []);
function setSelecting(on) { state.selecting = on; state.picked.clear(); renderList(); }
function pickShown() {
  for (const r of listRows()) if (r.id && !isProtected(r.u)) state.picked.add(r.u);
  renderList();
}
// What is left of an automatic unfollow is saved before every account, so closing the page loses nothing.
function saveQueue(us) {
  state.queue = us.length ? { us, at: Date.now() } : null;
  if (state.uid) storageSet({ [batchStoreKey(state.uid)]: state.queue });
  updateResume();
}
const queuedRows = () => (state.lists ? queueRows(state.queue, state.lists.notback, state.white, Date.now()) : []);
async function otherTabWorking() {
  if (working || !(navigator.locks && typeof navigator.locks.query === 'function')) return false;
  try { return (await navigator.locks.query()).held.some((l) => l.name === WORK_LOCK) && !working; } catch (e) { return false; }
}
// Offers to continue, or says that another tab is on it.
let resumeTimer = 0, resumeSeq = 0;
async function updateResume() {
  const seq = ++resumeSeq;
  clearTimeout(resumeTimer);
  if (state.batch || !queuedRows().length) { ui.resume.hidden = true; return; }
  const busy = await otherTabWorking();
  if (seq !== resumeSeq) return;
  const n = queuedRows().length;
  ui.resume.hidden = !!state.batch || !n;
  ui.resumeText.textContent = t(busy ? 'resumeBusy' : 'resumeLeft', { n: num(n) });
  ui.resumeGo.hidden = ui.resumeDrop.hidden = busy;
  if (busy) resumeTimer = setTimeout(updateResume, 5000); // that tab may close without a word
}
function batchSay(text) { ui.batchStatus.textContent = text; ui.batchStatus.hidden = !text; }
// The first N of the list as shown, the picked accounts, or (resume) what an earlier run left.
async function startBatch(resume) {
  if (state.batch) { state.batch.cancelled = true; return; }
  if (state.running) { toast(t('unfollowBusy')); return; }
  if (state.countsRun) { toast(t('batchCountsBusy')); return; }
  if (!state.lists || (!resume && state.tab !== 'notback')) return;
  if (Date.now() < state.actions.pausedUntil) { toast(t('unfollowBlocked', { t: fmtT(state.actions.pausedUntil) })); return; }
  const sp = speed();
  const left = dayLeft(state.actions.times, Date.now(), sp);
  if (!left) { toast(t('unfollowLimitDay', { n: sp.perDay })); return; }
  const picked = !resume && state.selecting;
  const all = resume ? queuedRows() : picked ? pickedRows() : listRows().filter((r) => r.id && !isProtected(r.u)).slice(0, Number(ui.batchCount.value) || 25);
  if (!all.length) { toast(t(picked ? 'pickNothing' : 'batchNothing')); return; }
  const rows = all.slice(0, left), rest = all.slice(left).map((r) => r.u); // the rest waits for tomorrow's limit
  const who = t(resume ? 'whoLeft' : picked ? 'whoPicked' : 'whoFirst', { n: num(rows.length) }) + (rest.length ? ' ' + t('whoRest', { n: num(rest.length) }) : '');
  const vars = { who, a: Math.round(sp.minMs / 1000), b: Math.round(sp.maxMs / 1000), h: sp.perHour, eta: fmtDur(batchEstimate(rows.length, sp, state.actions.times, Date.now(), 2000)) };
  if (!await askConfirm('batchTitle', state.speed === 'safe' ? 'batchConfirm' : 'batchConfirmRisky', 'batchOk', vars)) return;
  withWork(() => {
    state.actions.warned = true;
    saveActions();
    state.selecting = false;
    state.picked.clear();
    return runBatch(rows, sp, rest);
  });
}
async function runBatch(rows, sp, rest) {
  const uid = state.uid;
  const b = { cancelled: false, done: 0, skipped: 0, total: rows.length + rest.length };
  state.batch = b;
  labelBatch();
  let gap = nextGap(sp, Math.random), fails = 0, end = '', why = '';
  try {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      saveQueue(rows.slice(i).map((x) => x.u).concat(rest));
      // Wait for the gap and the caps, a second at a time so Stop and an account switch are seen quickly.
      for (;;) {
        if (b.cancelled || state.uid !== uid) break;
        const w = actionWait(state.actions.times, Date.now(), sp, state.actions.pausedUntil, gap);
        if (!w.ms) break;
        if (w.why === 'day' || w.why === 'paused') { end = w.why; break; }
        batchSay(w.why === 'hour'
          ? t('batchHour', { a: num(b.done), b: num(b.total), t: fmtT(Date.now() + w.ms) })
          : t('batchNext', { a: num(b.done), b: num(b.total), s: Math.ceil(w.ms / 1000) }));
        await sleep(Math.min(1000, w.ms));
      }
      if (end || b.cancelled || state.uid !== uid) break;
      // Already handled since the batch started: protected meanwhile, or no longer in the list.
      if (isProtected(r.u) || !state.lists || !state.lists.notback.some((x) => x.u === r.u)) { b.skipped++; continue; }
      batchSay(t('batchNow', { u: r.u, i: num(i + 1), b: num(b.total) }));
      try {
        if (await preflight('unfollow', r) !== 'go') {
          b.skipped++;
          renderList();
          await sleep(1500 + Math.random() * 1500); // the check itself was a request; space the next one
          continue;
        }
        await unfollowRequest(r);
        state.actions.times.push(Date.now());
        saveActions();
        addLog('unfollow', r);
        recordUnfollow(r);
        b.done++;
        fails = 0;
        gap = nextGap(sp, Math.random);
        renderList();
      } catch (e) {
        if (e instanceof ActionBlocked || e instanceof RateLimited) {
          state.actions.pausedUntil = Date.now() + (e instanceof ActionBlocked ? ACT.blockPauseMs : ACT.rateLimitPauseMs);
          saveActions();
          end = 'paused';
          break;
        }
        why = e && e.message ? e.message : String(e);
        b.skipped++;
        // A login problem, or three failures in a row, means something is off: stop rather than push on.
        if (e instanceof AuthError || ++fails >= 3) { end = 'error'; break; }
      }
      labelBatch();
    }
    if (!end && !b.cancelled && state.uid === uid) {
      saveQueue(rest);
      if (rest.length) end = 'day';
    }
  } finally {
    state.batch = null;
    labelBatch();
    updateResume();
    const v = { a: num(b.done), b: num(b.total), t: fmtT(state.actions.pausedUntil), r: why };
    const msg = end === 'paused' ? t('batchEndPaused', v)
      : end === 'day' ? t('batchEndDay', v)
      : end === 'error' ? t('batchEndError', v)
      : b.cancelled || state.uid !== uid ? t('batchEndStopped', v)
      : t('batchEndDone', v);
    batchSay(msg + (b.skipped ? ' ' + t('batchSkipped', { n: num(b.skipped) }) : ''));
    toast(msg);
    renderList();
  }
}
