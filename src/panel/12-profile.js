// --- "does this profile follow me?" pill, shown while a profile page is open
const REL_TTL_MS = 10 * 60 * 1000;
const REL_COOLDOWN_MS = 20 * 60 * 1000;
const relCache = new Map(); // uid:username -> { at, rel }
let relPath = '', relTimer = 0, relSeq = 0, relUser = '';
// Two ways to ask Instagram live. First the profile-info request the site itself makes when it
// opens a profile; if that route is broken, find the account id through search and ask the
// friendship endpoint. Login and rate-limit errors stop both routes at once.
const isMe = (id) => { const me = cookie('ds_user_id'); return !!(me && id && id === me); };
async function fetchRelationship(username) {
  let firstError = null;
  try {
    const rel = await relFromProfileInfo(username);
    noteHealth('profile', '');
    return rel;
  } catch (e) {
    if (e instanceof AuthError || e instanceof RateLimited) throw e;
    firstError = e;
  }
  try {
    return await relFromSearch(username);
  } catch (e) {
    if (e instanceof AuthError || e instanceof RateLimited) throw e;
    const a = firstError && firstError.message ? firstError.message : 'profile lookup failed';
    const b = e && e.message ? e.message : 'search lookup failed';
    throw new Error('profile info: ' + a + ' | search: ' + b);
  }
}
async function relFromProfileInfo(username) {
  const j = await igGet('/api/v1/users/web_profile_info/?username=' + encodeURIComponent(username));
  const u = j && j.data && j.data.user;
  if (!u) throw new Error('profile info came back empty');
  const id = u.id != null ? String(u.id) : '';
  if (typeof u.follows_viewer === 'boolean' || typeof u.followed_by_viewer === 'boolean') {
    return { id, self: isMe(id), followsYou: !!u.follows_viewer, youFollow: !!u.followed_by_viewer, youRequested: !!u.requested_by_viewer, theyRequested: !!u.has_requested_viewer };
  }
  if (!id) throw new Error('profile info had no viewer fields');
  return relFromFriendship(id);
}
async function relFromFriendship(id) {
  const st = await igGet(API.friendship(encodeURIComponent(id)), ASK.rel);
  if (!st || typeof st.followed_by !== 'boolean') throw new Error('friendship status unavailable');
  return { id, self: isMe(id), followsYou: !!st.followed_by, youFollow: !!st.following, youRequested: !!st.outgoing_request, theyRequested: !!st.incoming_request };
}
async function relFromSearch(username) {
  const j = await igGet('/api/v1/web/search/topsearch/?context=blended&query=' + encodeURIComponent(username) + '&include_reel=false', ASK.search);
  const hits = j && Array.isArray(j.users) ? j.users : [];
  const hit = hits.map((x) => x && x.user).find((u) => u && typeof u.username === 'string' && u.username.toLowerCase() === username);
  if (!hit || hit.pk == null) throw new Error('search did not return this profile');
  return relFromFriendship(String(hit.pk));
}
function renderRel(username, rel, status, note) {
  ui.rel.hidden = false;
  ui.rel.classList.remove('err');
  ui.relDot.className = 'dot';
  ui.relName.textContent = '@' + username;
  ui.rel.title = note || t('pillTitleClick');
  if (status === 'loading') { ui.relDot.classList.add('loading'); ui.relText.textContent = t('pillChecking'); return; }
  if (!rel) { ui.rel.classList.add('err'); ui.relText.textContent = status || t('pillCouldNot'); return; }
  if (rel.self) { ui.rel.hidden = true; return; }
  const d = describeRel(rel);
  ui.relDot.classList.add(d.tone);
  const left = (state.left.has(username) ? ' · ' + t('pillLeft', { d: fmtMD(state.left.get(username)) }) : '')
    + (state.loops.has(username) ? ' · ' + t('pillLoop', { d: fmtMD(state.loops.get(username).followedAt) }) : '');
  if (rel.stale) {
    ui.relText.textContent = t('pillAsOf', { text: t(d.key), when: fmtWhen(rel.stale) }) + left;
    if (!note) ui.rel.title = t('pillTitleLast');
  } else {
    ui.relText.textContent = t(d.key) + left;
    if (!note) ui.rel.title = t('pillTitleLive');
  }
}
// The answer from the last full check: no request at all.
function relFromSnapshot(username) {
  const snap = state.snap;
  if (!snap) return null;
  return {
    followsYou: snap.followers.some((r) => r.u === username),
    youFollow: snap.following.some((r) => r.u === username),
    youRequested: false,
    theyRequested: false,
    self: !!(snap.me && snap.me.toLowerCase() === username),
    stale: snap.at,
  };
}
// Opening a profile answers from the last full check. Instagram is asked live only when the pill
// is clicked, or when there is no local data yet, and never while it has asked us to slow down.
async function showRelFor(username, live) {
  const seq = ++relSeq;
  relUser = username;
  const key = state.uid + ':' + username; // the answer depends on who is logged in
  const cached = relCache.get(key);
  if (!live && cached && Date.now() - cached.at < REL_TTL_MS) { renderRel(username, cached.rel, null); return; }
  const local = relFromSnapshot(username);
  if (Date.now() < state.cooldownUntil) {
    const note = t('pillSlowNote', { t: fmtT(state.cooldownUntil) });
    if (local) renderRel(username, local, null, note);
    else renderRel(username, null, t('pillPaused', { t: fmtT(state.cooldownUntil) }), note);
    return;
  }
  if (!live && local) { renderRel(username, local, null); return; }
  renderRel(username, null, 'loading');
  try {
    const rel = await fetchRelationship(username);
    if (seq !== relSeq) return; // moved to another page meanwhile
    relCache.set(key, { at: Date.now(), rel });
    renderRel(username, rel, null);
    showHealth();
  } catch (e) {
    showHealth();
    if (seq !== relSeq) return;
    const reason = e && e.message ? e.message : String(e);
    try { console.warn('[Follow Back Checker] live check failed for @' + username + ': ' + reason); } catch (e2) { /* ignore */ }
    if (e instanceof RateLimited) {
      state.cooldownUntil = Date.now() + REL_COOLDOWN_MS;
      saveUi();
    }
    const note = t('pillFailed', { r: reason }) + (e instanceof RateLimited ? ' ' + t('pillSlowNote', { t: fmtT(state.cooldownUntil) }) : t('pillRetry'));
    if (local && !(e instanceof AuthError)) renderRel(username, local, null, note);
    else renderRel(username, null, e instanceof RateLimited ? t('pillPaused', { t: fmtT(state.cooldownUntil) }) : e instanceof AuthError ? t('pillLogin') : t('pillCouldNot'), note);
  }
}
function recheckRel() { if (relUser) { relCache.delete(state.uid + ':' + relUser); showRelFor(relUser, true); } }
