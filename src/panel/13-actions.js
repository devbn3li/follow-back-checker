// --- unfollow, one account per tap
class ActionBlocked extends Error { constructor(m) { super(m); this.name = 'ActionBlocked'; } }
function saveActions() { if (state.uid) storageSet({ [actStoreKey(state.uid)]: state.actions }); }
const speed = () => speedOf(state.speed);
function actionQuota() {
  const now = Date.now(), sp = speed();
  state.actions.times = state.actions.times.filter((x) => typeof x === 'number' && x > now - 86400000);
  const hour = state.actions.times.filter((x) => x > now - 3600000).length;
  return { hourLeft: Math.max(0, sp.perHour - hour), dayLeft: dayLeft(state.actions.times, now, sp) };
}
// Why an unfollow cannot happen right now, or null when it can.
function unfollowBlocker() {
  if (state.batch) return t('batchRunning');
  const sp = speed();
  const w = actionWait(state.actions.times, Date.now(), sp, state.actions.pausedUntil);
  if (w.why === 'paused') return t('unfollowBlocked', { t: fmtT(state.actions.pausedUntil) });
  if (w.why === 'gap') return t('unfollowWait', { s: Math.ceil(w.ms / 1000) });
  if (w.why === 'hour') return t('unfollowLimitHour', { n: sp.perHour });
  if (w.why === 'day') return t('unfollowLimitDay', { n: sp.perDay });
  return null;
}
// The first warning before any action, with the numbers of the chosen speed.
const warnVars = () => { const sp = speed(); return { h: sp.perHour, d: sp.perDay, s: Math.round(sp.minMs / 1000) }; };
async function postForm(path, headers, params) {
  let res;
  try {
    res = await fetch(location.origin + path, {
      method: 'POST', credentials: 'include',
      headers: Object.assign({ 'content-type': 'application/x-www-form-urlencoded' }, headers),
      body: new URLSearchParams(params).toString(),
    });
  } catch (e) { throw new Error(t('errNetwork')); }
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = JSON.parse(text.replace(/^for \(;;\);/, '')); } catch (e) { data = null; }
  return { status: res.status, data };
}
let sessionTokens = null;
async function webSessionTokens() {
  if (sessionTokens) return sessionTokens;
  try {
    const req = window.require;
    if (typeof req === 'function') {
      const d = req('DTSGInitialData'), l = req('LSD');
      if (d && d.token && l && l.token) { sessionTokens = { fbDtsg: d.token, lsd: l.token, revision: '' }; return sessionTokens; }
    }
  } catch (e) { /* not reachable from this world */ }
  sessionTokens = tokensFromHtml(document.documentElement.innerHTML);
  if (!sessionTokens) {
    try { const res = await fetch(location.origin + '/', { credentials: 'include' }); sessionTokens = tokensFromHtml(await res.text()); } catch (e) { sessionTokens = null; }
  }
  return sessionTokens;
}
// Asks Instagram to unfollow one account and only returns once Instagram confirms the follow is gone.
async function unfollowRequest(r) {
  const base = { 'x-csrftoken': cookie('csrftoken'), 'x-ig-app-id': API.appId, 'x-asbd-id': API.asbdId, 'x-requested-with': 'XMLHttpRequest' };
  // The REST route the web client used for years.
  let a = await postForm('/api/v1/friendships/destroy/' + encodeURIComponent(r.id) + '/', base, { container_module: 'profile', user_id: r.id });
  let verdict = judgeAction(a.status, a.data);
  if (verdict === 'blocked') throw new ActionBlocked('blocked');
  if (verdict !== 'ok') {
    const rest = a;
    // The GraphQL mutation the current web client runs from its own Unfollow button.
    const tokens = await webSessionTokens();
    if (!tokens) { if (rest.status < 500) noteHealth('unfollow', 'tokens', false, { route: 'rest', status: rest.status, data: rest.data }); throw new Error('session tokens not found'); }
    const params = {
      av: cookie('ds_user_id'), __d: 'www', __user: '0', __a: '1', __comet_req: '7',
      fb_dtsg: tokens.fbDtsg, jazoest: jazoest(tokens.fbDtsg), lsd: tokens.lsd,
      fb_api_caller_class: 'RelayModern', fb_api_req_friendly_name: ACT.friendlyName,
      variables: JSON.stringify({ target_user_id: r.id, container_module: 'profile', nav_chain: 'PolarisProfilePostsTabRoot:profilePage:1:via_cold_start' }),
      server_timestamps: 'true', doc_id: ACT.docId,
    };
    if (tokens.revision) { params.__rev = tokens.revision; params.__spin_r = tokens.revision; }
    a = await postForm('/api/graphql', Object.assign({}, base, { 'x-fb-friendly-name': ACT.friendlyName, 'x-fb-lsd': tokens.lsd }), params);
    verdict = judgeAction(a.status, a.data);
    if (verdict === 'blocked') throw new ActionBlocked('blocked');
    if (verdict !== 'ok') { noteAction('unfollow', 'graphql', a.status, a.data); throw new Error('HTTP ' + a.status); }
  }
  let confirmed = findFollowing(a.data, 0) === false;
  let st = null;
  try { st = await igGet(API.friendship(encodeURIComponent(r.id)), ASK.rel); } catch (e) { if (e instanceof AuthError) throw e; st = null; }
  if (st && st.following === true) { noteHealth('unfollow', 'ignored', false, { status: a.status, data: a.data }); throw new Error(t('unfollowStill')); }
  if (st && typeof st.following === 'boolean') confirmed = true;
  if (!confirmed) throw new Error(t('unfollowUnconfirmed'));
  noteHealth('unfollow', '');
}
// One friendships/show request right before an action, so a days-old list cannot cause a wrong one.
// Resolves to the verdict; anything but 'go' has already been explained to the user and applied to the lists.
async function preflight(kind, r) {
  if (!r.id) throw new Error('no account id');
  let st = null;
  try { st = await igGet(API.friendship(encodeURIComponent(r.id)), ASK.rel); } catch (e) { if (e instanceof AuthError || e instanceof RateLimited) throw e; st = null; }
  const v = preCheck(kind, st);
  if (v === 'go') return v;
  if (v === 'follows_you') { recordFollower(r, true); toast(t('preFollowsYou', { u: r.u })); }
  else if (v === 'not_following') { recordUnfollow(r, true); toast(t('preNotFollowing', { u: r.u })); }
  else if (v === 'left') { recordFollower(r, false); toast(t('preLeft', { u: r.u })); }
  else if (v === 'already') { recordFollow(r, true); toast(t('preAlready', { u: r.u })); }
  else if (v === 'requested') { addPending([{ u: r.u, id: r.id, name: r.name, pic: r.pic }]); toast(t('toastRequested', { u: r.u })); }
  else if (v === 'accepted') { recordFollow(r, true); removePending(r.u); toast(t('preAccepted', { u: r.u })); }
  else if (v === 'gone') { removePending(r.u); toast(t('preGone', { u: r.u })); }
  else toast(t('preUnknown'));
  return v;
}
// Adds or drops one account in the followers list after Instagram said so, with a history event.
function recordFollower(r, followsYou) {
  const snap = state.snap;
  if (!snap) return;
  const has = snap.followers.some((x) => x.u === r.u);
  if (followsYou === has) return;
  if (followsYou) snap.followers.push({ u: r.u, id: r.id, name: r.name || '', priv: !!r.priv, ver: !!r.ver, pic: r.pic || '' });
  else snap.followers = snap.followers.filter((x) => x.u !== r.u);
  const ev = { at: Date.now(), type: followsYou ? 'gained' : 'lost', u: r.u, name: r.name || '', priv: !!r.priv };
  state.hist = appendHistory(state.hist, pointFrom(snap), [ev], HIST_CAPS);
  noteDates([ev], snap.at);
  state.lists = derive(new Map(snap.following.map((x) => [x.u, x])), new Map(snap.followers.map((x) => [x.u, x])));
  refreshFlags();
  if (state.uid) storageSet({ [acctStoreKey(state.uid)]: { last: snap, prev: slimSnap(state.prev) }, [histStoreKey(state.uid)]: state.hist, [datesStoreKey(state.uid)]: state.dates });
  ui.ledger.textContent = t('ledger', { nf: num(snap.following.length), nfRaw: snap.following.length, nw: num(snap.followers.length), nwRaw: snap.followers.length });
  applyTiles();
}
// Keeps the lists and the history honest after an unfollow, without another full check.
// silent: Instagram said you already do not follow, so there is no event to record.
// The two per-account flags read off the history: who unfollowed you, and whom you followed again after an unfollow.
function refreshFlags() {
  const events = state.hist && Array.isArray(state.hist.events) ? state.hist.events : [];
  state.left = lostSince(events);
  state.loops = loopsFrom(events);
  state.react = reactivations(events);
}
function recordUnfollow(r, silent) {
  const snap = state.snap;
  if (!snap) return;
  snap.following = snap.following.filter((x) => x.u !== r.u);
  const evs = silent ? [] : [{ at: Date.now(), type: 'you_unfollowed', u: r.u, name: r.name || '', priv: !!r.priv }];
  state.hist = appendHistory(state.hist, pointFrom(snap), evs, HIST_CAPS);
  noteDates(evs, snap.at);
  state.lists = derive(new Map(snap.following.map((x) => [x.u, x])), new Map(snap.followers.map((x) => [x.u, x])));
  refreshFlags();
  if (state.uid) storageSet({ [acctStoreKey(state.uid)]: { last: snap, prev: slimSnap(state.prev) }, [histStoreKey(state.uid)]: state.hist, [datesStoreKey(state.uid)]: state.dates });
  ui.ledger.textContent = t('ledger', { nf: num(snap.following.length), nfRaw: snap.following.length, nw: num(snap.followers.length), nwRaw: snap.followers.length });
  applyTiles();
}
// Asks Instagram to follow one account. Resolves to 'following', or 'requested' for a private account.
async function followRequest(r) {
  const base = { 'x-csrftoken': cookie('csrftoken'), 'x-ig-app-id': API.appId, 'x-asbd-id': API.asbdId, 'x-requested-with': 'XMLHttpRequest' };
  let a = await postForm('/api/v1/friendships/create/' + encodeURIComponent(r.id) + '/', base, { container_module: 'profile', user_id: r.id });
  let verdict = judgeAction(a.status, a.data);
  if (verdict === 'blocked') throw new ActionBlocked('blocked');
  if (verdict !== 'ok') {
    // The older web route.
    a = await postForm('/web/friendships/' + encodeURIComponent(r.id) + '/follow/', base, {});
    verdict = judgeAction(a.status, a.data);
    if (verdict === 'blocked') throw new ActionBlocked('blocked');
    if (verdict !== 'ok') { noteAction('follow', 'web', a.status, a.data); throw new Error('HTTP ' + a.status); }
  }
  noteHealth('follow', '');
  let st = null;
  try { st = await igGet(API.friendship(encodeURIComponent(r.id)), ASK.rel); } catch (e) { if (e instanceof AuthError) throw e; st = null; }
  if (st && st.following === true) return 'following';
  if (st && st.outgoing_request === true) return 'requested';
  const fs = a.data && a.data.friendship_status;
  if (fs && fs.following === true) return 'following';
  if (fs && fs.outgoing_request === true) return 'requested';
  if (a.data && a.data.result === 'following') return 'following';
  if (a.data && a.data.result === 'requested') return 'requested';
  throw new Error(t('followUnconfirmed'));
}
function recordFollow(r, silent) {
  const snap = state.snap;
  if (!snap || snap.following.some((x) => x.u === r.u)) return;
  snap.following.push({ u: r.u, id: r.id, name: r.name || '', priv: !!r.priv, ver: !!r.ver, pic: r.pic || '' });
  const evs = silent ? [] : [{ at: Date.now(), type: 'you_followed', u: r.u, name: r.name || '', priv: !!r.priv }];
  state.hist = appendHistory(state.hist, pointFrom(snap), evs, HIST_CAPS);
  noteDates(evs, snap.at);
  state.lists = derive(new Map(snap.following.map((x) => [x.u, x])), new Map(snap.followers.map((x) => [x.u, x])));
  refreshFlags();
  if (state.uid) storageSet({ [acctStoreKey(state.uid)]: { last: snap, prev: slimSnap(state.prev) }, [histStoreKey(state.uid)]: state.hist, [datesStoreKey(state.uid)]: state.dates });
  ui.ledger.textContent = t('ledger', { nf: num(snap.following.length), nfRaw: snap.following.length, nw: num(snap.followers.length), nwRaw: snap.followers.length });
  applyTiles();
}
function followRow(r, row, btn) {
  btn.classList.remove('arm');
  btn.textContent = t('follow');
  return withWork(() => followRowNow(r, row, btn));
}
async function followRowNow(r, row, btn) {
  if (!state.actions.warned) {
    const ok = await askConfirm('unfollowWarnTitle', 'unfollowWarn', 'unfollowWarnOk', warnVars());
    if (!ok) return;
    state.actions.warned = true;
    saveActions();
  }
  const why = unfollowBlocker();
  if (why) { toast(why); return; }
  if (state.running) { toast(t('unfollowBusy')); return; }
  btn.disabled = true;
  btn.textContent = t('pillChecking');
  try {
    if (await preflight('follow', r) !== 'go') { renderList(); return; }
    const outcome = await followRequest(r);
    state.actions.times.push(Date.now());
    saveActions();
    if (outcome === 'following') {
      addLog('follow', r);
      recordFollow(r);
      toast(t('toastFollowed', { u: r.u }));
      renderList();
    } else {
      addLog('request', r);
      addPending([{ u: r.u, id: r.id, name: r.name, pic: r.pic, priv: r.priv }]);
      btn.remove();
      row.append(h('span', { class: 'chip live' }, t('liveYouRequested')));
      toast(t('toastRequested', { u: r.u }));
    }
  } catch (e) {
    if (e instanceof ActionBlocked || e instanceof RateLimited) {
      state.actions.pausedUntil = Date.now() + (e instanceof ActionBlocked ? ACT.blockPauseMs : ACT.rateLimitPauseMs);
      saveActions();
      toast(t('unfollowBlocked', { t: fmtT(state.actions.pausedUntil) }));
    } else {
      toast(t('followFailed', { r: e && e.message ? e.message : String(e) }));
    }
    btn.disabled = false;
    btn.textContent = t('follow');
  }
}
function unfollowRow(r, btn) {
  btn.classList.remove('arm');
  btn.textContent = t('unfollow');
  return withWork(() => unfollowRowNow(r, btn));
}
async function unfollowRowNow(r, btn) {
  if (!state.actions.warned) {
    const ok = await askConfirm('unfollowWarnTitle', 'unfollowWarn', 'unfollowWarnOk', warnVars());
    if (!ok) return;
    state.actions.warned = true;
    saveActions();
  }
  const why = unfollowBlocker();
  if (why) { toast(why); return; }
  if (state.running) { toast(t('unfollowBusy')); return; }
  btn.disabled = true;
  btn.textContent = t('pillChecking');
  try {
    if (await preflight('unfollow', r) !== 'go') { renderList(); return; }
    await unfollowRequest(r);
    state.actions.times.push(Date.now());
    saveActions();
    addLog('unfollow', r);
    recordUnfollow(r);
    toast(t('toastUnfollowed', { u: r.u }));
    renderList();
  } catch (e) {
    if (e instanceof ActionBlocked || e instanceof RateLimited) {
      state.actions.pausedUntil = Date.now() + (e instanceof ActionBlocked ? ACT.blockPauseMs : ACT.rateLimitPauseMs);
      saveActions();
      toast(t('unfollowBlocked', { t: fmtT(state.actions.pausedUntil) }));
    } else {
      toast(t('unfollowFailed', { r: e && e.message ? e.message : String(e) }));
    }
    btn.disabled = false;
    btn.textContent = t('unfollow');
  }
}
