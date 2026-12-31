// --- requests to Instagram, the check itself, and what the answers say about this version (health in core.js)
const HEALTH_KEY = 'fbc.health';
let health = healthFrom(null, SCRIPT_VERSION), healthSaved = health;
function noteHealth(part, code, sure, d) { health = healthNote(health, part, code, sure, Date.now(), d); }
// A follow, unfollow or cancel that every route turned down. A login page or a server error says nothing.
function noteAction(part, route, status, data) {
  if (status !== 401 && status !== 403 && status < 500) noteHealth(part, status === 404 ? 'missing' : 'refused', false, { route, status, data });
}

// check: { part, valid, own }. valid: the shape this version reads; an answer without it is a change on
// Instagram's side, never an empty result. own: asked about your own account, so a 404 is not a missing account.
const ASK = {
  me: { part: 'account', valid: SHAPES.account, own: true }, account: { part: 'account', valid: SHAPES.account },
  following: { part: 'following', valid: SHAPES.list, own: true }, followers: { part: 'followers', valid: SHAPES.list, own: true },
  rel: { part: 'relationship', valid: SHAPES.relationship }, relKnown: { part: 'relationship', valid: SHAPES.relationship, own: true },
  search: { part: 'profile', valid: SHAPES.search },
};
async function igGet(path, check) {
  const c = check || {};
  const odd = (code, status, data) => { if (c.part) noteHealth(c.part, code, !!c.own, { status, data }); };
  const headers = { 'x-ig-app-id': API.appId, 'x-asbd-id': API.asbdId, 'x-requested-with': 'XMLHttpRequest', accept: '*/*' };
  const csrf = cookie('csrftoken');
  if (csrf) headers['x-csrftoken'] = csrf;
  try { const claim = sessionStorage.getItem('www-claim-v2'); if (claim) headers['x-ig-www-claim'] = claim; } catch (e) { /* optional */ }
  let res;
  try { res = await fetch(location.origin + path, { headers, credentials: 'include' }); }
  catch (e) { throw new Error(t('errNetwork')); }
  if (res.status === 429) throw new RateLimited(t('errSlow'));
  if (res.status === 404 && c.own) { odd('missing', 404); throw new Changed(); }
  if (res.status === 404) throw new NotFound(t('errHttp', { s: 404, m: '' }));
  if (res.status === 401 || res.status === 403) throw new AuthError(t('errRefused', { s: res.status }));
  const type = res.headers.get('content-type') || '';
  if (!type.includes('json')) throw new AuthError(t('errLoggedOut'));
  let j;
  try { j = await res.json(); } catch (e) { odd('unreadable', res.status); throw new Error(t('errUnreadable')); }
  const msg = j && typeof j.message === 'string' ? j.message : '';
  if (/wait a few minutes|rate limit/i.test(msg)) throw new RateLimited(t('errSlow'));
  if (/login_required|checkpoint_required|challenge_required/i.test(msg)) throw new AuthError(t('errWantsLogin', { m: msg }));
  if (!res.ok) {
    if (res.status < 500 && c.part) noteHealth(c.part, 'refused', false, { status: res.status, data: j });
    throw new Error(t('errHttp', { s: res.status, m: msg ? ': ' + msg : '' }));
  }
  if (c.valid && !c.valid(j)) { odd('shape', res.status, j); throw new Changed(); }
  if (c.part) noteHealth(c.part, '');
  return j;
}
// One full pass over a list. Returns the accounts plus how many came back twice, which is the
// sign that the pages shifted under us and something else may have been skipped.
async function fetchList(kind, userId, onProgress, ctl, opts) {
  const o = opts || {};
  const out = new Map();
  let maxId = '', retries = 0, dupes = 0, requests = 0;
  for (;;) {
    if (ctl.cancelled) throw new Cancelled();
    let j;
    try { j = await igGet(API[kind](userId, maxId, o.pageSize, o.order), ASK[kind]); }
    catch (e) {
      if (e instanceof RateLimited && retries < PACE.rateLimitRetries) {
        retries++;
        await countdown(PACE.rateLimitWaitMs, (s) => onProgress(out.size, s), ctl);
        continue;
      }
      if (e instanceof RateLimited) throw new Error(t('errSlowTwice'));
      throw e;
    }
    const users = Array.isArray(j.users) ? j.users : [];
    for (const raw of users) {
      const rec = normalizeUser(raw);
      if (!rec) continue;
      if (out.has(rec.u)) dupes++; else out.set(rec.u, rec);
    }
    onProgress(out.size, null);
    maxId = j.next_max_id != null && j.next_max_id !== '' ? String(j.next_max_id) : '';
    if (!maxId || users.length === 0) break;
    requests++;
    // A longer pause every few pages keeps big accounts gentle on Instagram's limits.
    const extra = requests % PACE.longPauseEvery === 0 ? PACE.longPauseMs : 0;
    await sleep(extra + PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
  }
  return { users: out, dupes };
}
// prev: the last snapshot, to tell which accounts an incomplete list is missing.
async function runCheck(ctl, prog, prev) {
  const userId = cookie('ds_user_id');
  if (!userId) throw new AuthError(t('errLoginTab'));
  prog({ phase: 'info' });
  let totals = { following: null, followers: null, me: '' };
  try {
    const info = await igGet(API.info(userId), ASK.me);
    const u = info && info.user;
    if (u) totals = { following: typeof u.following_count === 'number' ? u.following_count : null, followers: typeof u.follower_count === 'number' ? u.follower_count : null, me: typeof u.username === 'string' ? u.username : '' };
  } catch (e) {
    if (e instanceof AuthError) throw e; // totals are only for the progress bar
  }
  // Instagram's lists are paged by offset, and their default order is not stable, so accounts can fall
  // between two pages. Each list is read in a fixed order (newest follow first); if anything came back
  // twice or the list is shorter than Instagram's own count, a second pass from the other end fills the gaps.
  const fetchComplete = async (kind, total) => {
    const report = (n, wait) => prog({ phase: kind, n, total, wait });
    let first;
    try { first = await fetchList(kind, userId, report, ctl, { order: 'date_followed_latest' }); }
    catch (e) {
      if (e instanceof AuthError || e instanceof RateLimited || e instanceof Cancelled) throw e;
      first = await fetchList(kind, userId, report, ctl); // the order parameter was refused; plain pass
    }
    const list = first.users;
    const shortBy = typeof total === 'number' ? total - list.size : 0;
    if (first.dupes > 0 || shortBy > 0) {
      await sleep(PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
      let second = null;
      try { second = await fetchList(kind, userId, report, ctl, { order: 'date_followed_earliest', pageSize: 100 }); }
      catch (e) { if (e instanceof AuthError || e instanceof RateLimited || e instanceof Cancelled) throw e; }
      if (second) second.users.forEach((rec, u) => { if (!list.has(u)) list.set(u, rec); });
    }
    // Nobody at all, while Instagram counts several: the list moved or was cut, it is not empty.
    if (!list.size && total >= 5) { noteHealth(kind, 'empty', true, { status: 200 }); throw new Changed(); }
    return list;
  };
  await sleep(PACE.minDelayMs, ctl);
  const following = await fetchComplete('following', totals.following);
  await sleep(PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
  const followers = await fetchComplete('followers', totals.followers);
  unifyNames(following, followers);
  // A list shorter than Instagram's own count (or a count we could not read) proves nothing about the accounts
  // missing from it. Ask about each one, and keep the ones left open as they were instead of recording an unfollow.
  const isShort = (got, total) => typeof total !== 'number' || got < total;
  const incomplete = { following: isShort(following.size, totals.following), followers: isShort(followers.size, totals.followers) };
  const known = renameSnap(prev, renamesBetween(prev, { at: 1, following: [...following.values()], followers: [...followers.values()] }));
  const answers = new Map();
  let throttled = false;
  // A 404 means the account is gone only while the same request still works for an account known to be there.
  let showWorks = null;
  const showIsThere = async () => {
    if (showWorks !== null) return showWorks;
    showWorks = false;
    const there = [...following.values(), ...followers.values()].find((r) => r.id);
    if (!there) return false;
    await sleep(PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
    try { await igGet(API.friendship(there.id), ASK.relKnown); showWorks = true; }
    catch (e) { if (e instanceof AuthError) throw e; if (e instanceof RateLimited) throttled = true; }
    return showWorks;
  };
  const wasMutual = (u) => known.following.some((x) => x.u === u) && known.followers.some((x) => x.u === u);
  const missing = missingRows(known, following, followers, incomplete).filter((r) => r.id).slice(0, MISSING_MAX);
  for (const [i, rec] of missing.entries()) {
    if (ctl.cancelled) throw new Cancelled();
    prog({ phase: 'verify', n: i + 1, total: missing.length });
    const ask = async (path, check, trusted) => {
      try { return await igGet(path, check); } catch (e) {
        if (e instanceof AuthError) throw e;
        if (e instanceof RateLimited) throttled = true;
        return e instanceof NotFound && await trusted() ? 'gone' : null;
      }
    };
    let a = await ask(API.friendship(rec.id), ASK.rel, showIsThere);
    // Gone from both lists at once is how a deactivated account looks, and the follow itself survives that.
    // Its own page settles it.
    if (!throttled && a !== 'gone' && !(a && a.following === false && a.followed_by === false) && !following.has(rec.u) && !followers.has(rec.u) && wasMutual(rec.u)) {
      await sleep(PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
      if (await ask(API.info(rec.id), ASK.account, () => totals.followers !== null) === 'gone') a = 'gone';
    }
    if (a) answers.set(rec.u, a);
    if (throttled) break;
    await sleep(PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
  }
  const unsure = settleMissing(known, following, followers, incomplete, answers);
  // The accounts that follow you but seem unfollowed by you are few. Ask Instagram about each one
  // directly, so an account that slipped between pages is never reported as one you don't follow.
  const fans = [];
  followers.forEach((rec, u) => { if (!following.has(u) && rec.id && !answers.has(u)) fans.push(rec); });
  if (!throttled && fans.length > 0 && fans.length <= VERIFY_MAX) {
    let i = 0;
    for (const rec of fans) {
      if (ctl.cancelled) throw new Cancelled();
      prog({ phase: 'verify', n: ++i, total: fans.length });
      try {
        const st = await igGet(API.friendship(rec.id), ASK.rel);
        if (st && st.following === true) following.set(rec.u, rec);
      } catch (e) {
        if (e instanceof AuthError) throw e;
        if (e instanceof RateLimited) break;
      }
      await sleep(PACE.minDelayMs + Math.random() * PACE.jitterMs, ctl);
    }
  }
  const short = (got, total) => typeof total === 'number' && got < total - Math.max(2, Math.ceil(total * 0.01));
  const partial = {};
  if (short(following.size, totals.following)) partial.following = { got: following.size, total: totals.following };
  if (short(followers.size, totals.followers)) partial.followers = { got: followers.size, total: totals.followers };
  return {
    at: Date.now(), uid: userId, me: totals.me, totals,
    partial: Object.keys(partial).length ? partial : null, unsure,
    following: [...following.values()], followers: [...followers.values()],
  };
}
