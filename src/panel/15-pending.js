// --- follower counts, pending requests, cancelling, undo

// Followers and following of the accounts shown, one paced request each, at most COUNTS.max per tap.
async function loadCounts() {
  if (state.countsRun) { state.countsRun.cancelled = true; return; }
  if (!state.lists || state.running) { if (state.running) toast(t('unfollowBusy')); return; }
  if (state.batch) { toast(t('batchRunning')); return; }
  if (Date.now() < state.countsPausedUntil) { toast(t('countsPaused', { t: fmtT(state.countsPausedUntil) })); return; }
  const fresh = (u) => state.counts[u] && Date.now() - state.counts[u].at < COUNTS.ttlMs;
  const todo = listRows().filter((r) => r.id && !fresh(r.u)).slice(0, COUNTS.max);
  if (!todo.length) { toast(t('countsNothing')); return; }
  const ctl = { cancelled: false };
  state.countsRun = ctl;
  let done = 0;
  const label = () => { ui.countsStop.textContent = t('loadingCounts', { a: num(done), b: num(todo.length) }); };
  label();
  ui.countsStop.hidden = false;
  ui.countsBtn.hidden = true;
  try {
    for (const r of todo) {
      if (ctl.cancelled) break;
      const j = await igGet(API.info(encodeURIComponent(r.id)), ASK.account);
      const u = j && j.user;
      if (u && typeof u.follower_count === 'number' && typeof u.following_count === 'number') {
        state.counts[r.u] = { fw: u.follower_count, fg: u.following_count, at: Date.now() };
      }
      done++;
      label();
      if (done % 10 === 0) { saveCounts(); renderList(); }
      if (done < todo.length && !ctl.cancelled) await sleep(PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
    }
    toast(t(ctl.cancelled || done < todo.length ? 'countsStopped' : 'countsDone', { n: num(done) }));
  } catch (e) {
    if (e instanceof Cancelled) toast(t('countsStopped', { n: num(done) }));
    else {
      if (e instanceof RateLimited) { state.countsPausedUntil = Date.now() + REL_COOLDOWN_MS; saveUi(); toast(t('countsPaused', { t: fmtT(state.countsPausedUntil) })); }
      else toast(t('liveFailed', { r: e && e.message ? e.message : String(e) }));
    }
  } finally {
    state.countsRun = null;
    saveCounts();
    ui.countsStop.hidden = true;
    renderList();
    showHealth();
  }
}
function saveCounts() {
  state.counts = pruneCounts(state.counts, Date.now(), COUNTS.cap, COUNTS.ttlMs);
  storageSet({ [COUNTS_KEY]: state.counts });
}
// Withdraws one follow request; the same route the site uses, confirmed with friendships/show.
async function cancelRequest(r) {
  const base = { 'x-csrftoken': cookie('csrftoken'), 'x-ig-app-id': API.appId, 'x-asbd-id': API.asbdId, 'x-requested-with': 'XMLHttpRequest' };
  const a = await postForm('/api/v1/friendships/destroy/' + encodeURIComponent(r.id) + '/', base, { container_module: 'profile', user_id: r.id });
  const verdict = judgeAction(a.status, a.data);
  if (verdict === 'blocked') throw new ActionBlocked('blocked');
  if (verdict !== 'ok') { noteAction('cancel', 'rest', a.status, a.data); throw new Error('HTTP ' + a.status); }
  noteHealth('cancel', '');
  let st = null;
  try { st = await igGet(API.friendship(encodeURIComponent(r.id)), ASK.rel); } catch (e) { if (e instanceof AuthError) throw e; st = null; }
  if (st && (st.outgoing_request === true || st.following === true)) throw new Error(t('unfollowStill'));
  const fs = a.data && a.data.friendship_status;
  if (!st && !(fs && fs.outgoing_request === false)) throw new Error(t('unfollowUnconfirmed'));
}
// The id of a pending account, looked up once when the import did not carry it.
async function resolveId(p) {
  if (p.id) return p.id;
  const rel = await fetchRelationship(p.u);
  if (!rel.id) throw new Error('no account id');
  p.id = rel.id;
  state.pending = state.pending.map((x) => (x.u === p.u ? Object.assign({}, x, { id: rel.id }) : x)); // p may be from before the data was read again
  savePending();
  return p.id;
}
function checkPendingRow(p, row, btn) {
  if (btn.disabled) return;
  if (Date.now() < state.cooldownUntil) { toast(t('pillPaused', { t: fmtT(state.cooldownUntil) })); return; }
  return withWork(() => checkPendingRowNow(p, row, btn));
}
async function checkPendingRowNow(p, row, btn) {
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = t('pillChecking');
  try {
    await resolveId(p);
    const v = await preflight('cancel', p);
    if (v === 'go') {
      let chip = row.querySelector('.chip.live');
      if (!chip) { chip = h('span', { class: 'chip live' }); row.insertBefore(chip, row.acts && row.acts.parentNode === row ? row.acts : null); }
      chip.textContent = t('pendingStill');
    } else if (v !== 'unknown') renderList();
  } catch (e) {
    if (e instanceof RateLimited) { state.cooldownUntil = Date.now() + REL_COOLDOWN_MS; saveUi(); }
    toast(t('liveFailed', { r: e && e.message ? e.message : String(e) }));
  } finally {
    btn.textContent = label;
    btn.disabled = false;
  }
}
// Runs one write action under the shared limits: the warning once, the blocker, then the pre-check, the request and the log.
function runAction(kind, r, btn, label, undoOf) {
  return withWork(() => runActionNow(kind, r, btn, label, undoOf));
}
async function runActionNow(kind, r, btn, label, undoOf) {
  if (!state.actions.warned) {
    const ok = await askConfirm('unfollowWarnTitle', 'unfollowWarn', 'unfollowWarnOk', warnVars());
    if (!ok) return false;
    state.actions.warned = true;
    saveActions();
  }
  const why = unfollowBlocker();
  if (why) { toast(why); return false; }
  if (state.running) { toast(t('unfollowBusy')); return false; }
  btn.disabled = true;
  btn.textContent = t('pillChecking');
  try {
    if (kind === 'cancel') await resolveId(r);
    if (await preflight(kind, r) !== 'go') { renderList(); return false; }
    let logged = kind;
    if (kind === 'cancel') { await cancelRequest(r); removePending(r.u); toast(t('toastReqCancelled', { u: r.u })); }
    else if (kind === 'unfollow') { await unfollowRequest(r); recordUnfollow(r); toast(t('toastUnfollowed', { u: r.u })); }
    else {
      const outcome = await followRequest(r);
      if (outcome === 'following') { recordFollow(r); toast(t('toastFollowed', { u: r.u })); }
      else { logged = 'request'; addPending([{ u: r.u, id: r.id, name: r.name, pic: r.pic, priv: r.priv }]); toast(t('toastRequested', { u: r.u })); }
    }
    state.actions.times.push(Date.now());
    saveActions();
    addLog(logged, r, undoOf);
    renderList();
    return true;
  } catch (e) {
    if (e instanceof ActionBlocked || e instanceof RateLimited) {
      state.actions.pausedUntil = Date.now() + (e instanceof ActionBlocked ? ACT.blockPauseMs : ACT.rateLimitPauseMs);
      saveActions();
      toast(t('unfollowBlocked', { t: fmtT(state.actions.pausedUntil) }));
    } else {
      toast(t(kind === 'cancel' ? 'cancelFailed' : kind === 'unfollow' ? 'unfollowFailed' : 'followFailed', { r: e && e.message ? e.message : String(e) }));
    }
    btn.disabled = false;
    btn.textContent = label;
    return false;
  }
}
function cancelRow(p, row, btn) { return runAction('cancel', p, btn, t('cancelReq')); }
// Undo does the opposite action for the account in the log entry, and records both sides.
function undoRow(e, row, btn) {
  const rec = Object.assign({ u: e.u, id: e.id, name: e.name, priv: e.priv, pic: e.pic }, lookupRecord(e.u) || {}, e.id ? { id: e.id } : {});
  if (!rec.id) { toast(t('preUnknown')); return; }
  return runAction(UNDO[e.type], rec, btn, t('undo'), e);
}
function watchProfile() {
  const path = location.pathname;
  if (path === relPath) return;
  relPath = path;
  clearTimeout(relTimer);
  const username = profileUsername(path);
  if (!username) { relUser = ''; relSeq++; ui.rel.hidden = true; return; }
  relTimer = setTimeout(() => showRelFor(username), 600);
}

// Inside the Android app, Instagram's "Open Instagram" / "Use the app" links point at the official
// app and would only show an error page. Hide them; the app also ignores that link scheme.
function hideAppPrompts() {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('a[href^="intent:"], a[href*="applink.instagram.com"] { display: none !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  } catch (e) { /* older WebView: the navigation is blocked by the app anyway */ }
}
