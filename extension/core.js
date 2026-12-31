// Follow Back Checker: pure logic shared by the extension, the Android app, the export reader and the tests.
// No DOM, no network, no storage here; everything is a plain function of its inputs.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FBC_CORE = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const num = (v) => Number(v || 0).toLocaleString('en-US');
  const plural = (n, w) => (n === 1 ? w : w + 's');
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '0%');
  const USERNAME = /^[a-z0-9._]{1,30}$/;

  // One account as Instagram's list endpoints describe it.
  function normalizeUser(u) {
    if (!u || typeof u.username !== 'string') return null;
    const name = u.username.trim().toLowerCase();
    if (!name) return null;
    return {
      u: name,
      id: u.pk != null ? String(u.pk) : u.pk_id != null ? String(u.pk_id) : u.id != null ? String(u.id) : '',
      name: typeof u.full_name === 'string' ? u.full_name : '',
      priv: !!u.is_private,
      ver: !!u.is_verified,
      pic: typeof u.profile_pic_url === 'string' && /^https:\/\//.test(u.profile_pic_url) ? u.profile_pic_url : '',
    };
  }

  // following and followers are Maps keyed by username.
  function derive(following, followers) {
    const notback = [], fans = [], mutual = [];
    following.forEach((rec, u) => { if (followers.has(u)) mutual.push(rec); else notback.push(rec); });
    followers.forEach((rec, u) => { if (!following.has(u)) fans.push(rec); });
    return { notback, fans, mutual };
  }

  // What changed between two snapshots of the same account.
  function diff(prev, last) {
    if (!prev || !last) return null;
    // The logged-in user id settles it; the username only decides when a snapshot has no id, since you can rename too.
    const sameUid = !!(prev.uid && prev.uid === last.uid);
    if (!sameUid && prev.me && last.me && prev.me.toLowerCase() !== last.me.toLowerCase()) return null;
    const names = (rows) => new Set(rows.map((r) => r.u));
    const pf = names(prev.followers), lf = names(last.followers), pg = names(prev.following), lg = names(last.following);
    // An account that was in both of your lists and is now in neither did not unfollow you while you
    // unfollowed it in the same breath: it deactivated (or was removed). The mirror image is one that
    // shows up in both lists at once, which is a deactivated account coming back or a brand-new mutual.
    const goneNames = new Set(prev.following.filter((r) => pf.has(r.u) && !lg.has(r.u) && !lf.has(r.u)).map((r) => r.u));
    const backNames = new Set(last.following.filter((r) => lf.has(r.u) && !pg.has(r.u) && !pf.has(r.u)).map((r) => r.u));
    return {
      since: prev.at,
      gained: last.followers.filter((r) => !pf.has(r.u) && !backNames.has(r.u)),
      lost: prev.followers.filter((r) => !lf.has(r.u) && !goneNames.has(r.u)),
      youFollowed: last.following.filter((r) => !pg.has(r.u) && !backNames.has(r.u)),
      youUnfollowed: prev.following.filter((r) => !lg.has(r.u) && !goneNames.has(r.u)),
      gone: prev.following.filter((r) => goneNames.has(r.u)),
      back: last.following.filter((r) => backNames.has(r.u)),
    };
  }

  const isSnap = (s) => !!(s && typeof s.at === 'number' && Array.isArray(s.following) && Array.isArray(s.followers));
  // The snapshot before the last one is only compared against (diff, history seeding), so it is kept without
  // the picture links and ids that make up most of a snapshot's size.
  function slimSnap(snap) {
    if (!isSnap(snap)) return null;
    const slim = (rows) => rows.filter((r) => r && typeof r.u === 'string').map((r) => ({ u: r.u, name: r.name || '', priv: !!r.priv }));
    return Object.assign({}, snap, { following: slim(snap.following), followers: slim(snap.followers) });
  }

  // --- renamed accounts. Everything is stored under the username, so when the account behind an id shows
  // up under another username, what was kept under the old one moves to the new one before comparing.
  // Returns a Map old username -> new username.
  function renamesBetween(prev, last) {
    const out = new Map();
    if (!isSnap(prev) || !isSnap(last)) return out;
    const now = new Map(); // id -> username, or null when the id came with two usernames and proves nothing
    for (const r of last.following.concat(last.followers)) {
      if (r.id) now.set(r.id, now.has(r.id) && now.get(r.id) !== r.u ? null : r.u);
    }
    for (const r of prev.following.concat(prev.followers)) {
      const u = r.id ? now.get(r.id) : null;
      if (u && u !== r.u) out.set(r.u, u);
    }
    return out;
  }
  // Rows of any kind that carry a username in u (accounts, events, log entries, pending requests).
  function renameRows(rows, map) {
    return (rows || []).map((r) => (r && map.has(r.u) ? Object.assign({}, r, { u: map.get(r.u) }) : r));
  }
  function renameSnap(snap, map) {
    if (!isSnap(snap) || !map.size) return snap;
    const once = (rows) => [...new Map(renameRows(rows, map).map((r) => [r.u, r])).values()];
    return Object.assign({}, snap, { following: once(snap.following), followers: once(snap.followers) });
  }
  // An object keyed by username, or by "tab:username" (the ticks). Renamed entries go in last, so an account
  // that takes over a username another one just left does not lose its data to it.
  function renameKeys(obj, map) {
    const out = {}, moved = {};
    for (const [k, v] of Object.entries(obj || {})) {
      const cut = k.indexOf(':') + 1, u = k.slice(cut);
      if (map.has(u)) moved[k.slice(0, cut) + map.get(u)] = v; else out[k] = v;
    }
    return Object.assign(out, moved);
  }
  function renameEvents(map, last, at) {
    const rec = new Map(last.following.concat(last.followers).map((r) => [r.u, r]));
    return [...map.entries()].map(([from, u]) => { const r = rec.get(u) || {}; return { at, type: 'renamed', u, from, name: r.name || '', priv: !!r.priv }; });
  }
  // The two lists of one check are read minutes apart; an account renamed in between is one account.
  function unifyNames(following, followers) {
    const byId = new Map();
    followers.forEach((r, u) => { if (r.id) byId.set(r.id, byId.has(r.id) ? null : u); });
    for (const [u, r] of [...following.entries()]) {
      const later = r.id ? byId.get(r.id) : null;
      if (!later || later === u) continue;
      following.delete(u);
      following.set(later, followers.get(later));
    }
  }

  // --- incomplete lists. short: { following, followers }, true for a list that came back with fewer accounts
  // than Instagram counts. An account missing from such a list proves nothing by itself, so it is asked about.
  // The ones to ask about, those left open by the last check first.
  function missingRows(prev, following, followers, short) {
    const out = new Map();
    if (!isSnap(prev)) return [];
    const add = (rows, list) => rows.forEach((r) => { if (!list.has(r.u) && !out.has(r.u)) out.set(r.u, r); });
    if (short.following) add(prev.following, following);
    if (short.followers) add(prev.followers, followers);
    return [...out.values()].sort((a, b) => (b.unsure ? 1 : 0) - (a.unsure ? 1 : 0));
  }
  // answers: Map username -> a friendships/show answer, or 'gone' when the account no longer exists.
  // Still there: back in the list. Really gone: stays out, and the comparison records it. No answer: kept as
  // it was and marked unsure, so no event is made up. Changes both Maps; returns how many stayed unsure.
  function settleMissing(prev, following, followers, short, answers) {
    if (!isSnap(prev)) return 0;
    const open = new Set();
    const settle = (rows, list, field) => {
      for (const r of rows) {
        if (list.has(r.u)) continue;
        const a = answers.get(r.u);
        const v = a === 'gone' ? false : a && typeof a === 'object' ? a[field] : null;
        if (v === false) continue;
        const rec = Object.assign({}, r);
        delete rec.unsure;
        if (v !== true) { rec.unsure = true; open.add(r.u); }
        list.set(r.u, rec);
      }
    };
    if (short.following) settle(prev.following, following, 'following');
    if (short.followers) settle(prev.followers, followers, 'followed_by');
    return open.size;
  }

  // History: one point per check plus one event per change.
  function pointFrom(snap) {
    const followers = new Set(snap.followers.map((r) => r.u));
    let mutual = 0;
    for (const r of snap.following) if (followers.has(r.u)) mutual++;
    return { at: snap.at, following: snap.following.length, followers: snap.followers.length, mutual, notback: snap.following.length - mutual };
  }
  // priorGone: usernames whose account is currently recorded as deactivated (see goneSet). An account
  // that comes back to both lists is 'reactivated' when we saw it go; otherwise it is a new mutual follow.
  function eventsFrom(d, at, priorGone) {
    if (!d) return [];
    const gone = priorGone || new Set();
    const mk = (type, rows) => (rows || []).map((r) => ({ at, type, u: r.u, name: r.name || '', priv: !!r.priv }));
    const back = d.back || [];
    const returned = back.filter((r) => gone.has(r.u));
    const fresh = back.filter((r) => !gone.has(r.u));
    // A known-away account that reappears in one list only came back (both follows restored) and then
    // lost the other edge before this check: in following only, it unfollowed you; in followers only,
    // you unfollowed it. Neither is an action of yours to file as "you followed" or "they followed".
    const youFollowed = (d.youFollowed || []).filter((r) => !gone.has(r.u));
    const gained = (d.gained || []).filter((r) => !gone.has(r.u));
    const backThenLeft = (d.youFollowed || []).filter((r) => gone.has(r.u));
    const backThenDropped = (d.gained || []).filter((r) => gone.has(r.u));
    return [
      ...mk('gained', gained), ...mk('lost', d.lost),
      ...mk('you_followed', youFollowed), ...mk('you_unfollowed', d.youUnfollowed),
      ...mk('deactivated', d.gone), ...mk('reactivated', returned),
      ...mk('gained', fresh), ...mk('you_followed', fresh),
      ...mk('reactivated', backThenLeft), ...mk('lost', backThenLeft),
      ...mk('reactivated', backThenDropped), ...mk('you_unfollowed', backThenDropped),
    ];
  }
  // Well-formed events, oldest first. Stored histories are trusted, but a damaged entry must not break a load.
  function validEvents(events) {
    return (Array.isArray(events) ? events : []).filter((e) => e && typeof e.u === 'string' && typeof e.at === 'number').sort((a, b) => a.at - b.at);
  }
  // Usernames whose latest deactivated/reactivated event says they are away right now.
  function goneSet(events) {
    const state = new Map();
    for (const e of validEvents(events)) {
      if (e.type === 'deactivated') state.set(e.u, true);
      else if (e.type === 'reactivated' || e.type === 'gained' || e.type === 'you_followed') state.set(e.u, false);
    }
    return new Set([...state.entries()].filter(([, away]) => away).map(([u]) => u));
  }
  // Accounts that deactivated and came back: username -> { goneAt, backAt } of the latest such pair.
  function reactivations(events) {
    const away = new Map(), out = new Map();
    for (const e of validEvents(events)) {
      if (e.type === 'deactivated') { away.set(e.u, e.at); out.delete(e.u); }
      else if (e.type === 'reactivated' && away.has(e.u)) { out.set(e.u, { goneAt: away.get(e.u), backAt: e.at }); away.delete(e.u); }
    }
    return out;
  }
  // Histories recorded before deactivations were understood hold a 'lost' and a 'you_unfollowed' for
  // the same account at the same check (and later a 'gained' plus 'you_followed'). Fold those pairs
  // into 'deactivated' / 'reactivated'. Idempotent; returns the same array when nothing changes.
  function reclassifyEvents(events) {
    const list = validEvents(events); // a damaged entry is dropped, which counts as a change
    const key = (e) => e.at + '\u0000' + e.u;
    const types = new Map();
    for (const e of list) {
      const k = key(e);
      if (!types.has(k)) types.set(k, new Set());
      types.get(k).add(e.type);
    }
    const isGone = (e) => { const s = types.get(key(e)); return s && s.has('lost') && s.has('you_unfollowed'); };
    const isBack = (e) => { const s = types.get(key(e)); return s && s.has('gained') && s.has('you_followed'); };
    let changed = list.length !== (Array.isArray(events) ? events.length : 0);
    const out = [];
    const away = new Set();
    const folded = new Set(); // at+user pairs already turned into a reactivation, so the twin is dropped too
    for (const e of list) {
      if (e.type === 'deactivated') { away.add(e.u); out.push(e); continue; }
      if (e.type === 'reactivated') { away.delete(e.u); out.push(e); continue; }
      if ((e.type === 'lost' || e.type === 'you_unfollowed') && isGone(e)) {
        changed = true;
        if (e.type === 'lost') { out.push(Object.assign({}, e, { type: 'deactivated' })); away.add(e.u); }
        continue; // the you_unfollowed twin is dropped
      }
      if ((e.type === 'gained' || e.type === 'you_followed') && isBack(e) && (away.has(e.u) || folded.has(key(e)))) {
        changed = true;
        folded.add(key(e));
        if (e.type === 'gained') { out.push(Object.assign({}, e, { type: 'reactivated' })); away.delete(e.u); }
        continue; // the you_followed twin is dropped
      }
      if (e.type === 'gained' || e.type === 'you_followed') away.delete(e.u);
      out.push(e);
    }
    return changed ? out : events;
  }
  function appendHistory(hist, point, events, caps) {
    const base = hist && Array.isArray(hist.points) && Array.isArray(hist.events) ? hist : { points: [], events: [] };
    const points = base.points.filter((p) => p && typeof p.at === 'number' && p.at !== point.at).concat([point]).sort((a, b) => a.at - b.at);
    const evs = base.events.concat(events).sort((a, b) => a.at - b.at);
    return { points: points.slice(-caps.points), events: evs.slice(-caps.events) };
  }
  function groupEvents(events) {
    const byAt = new Map();
    for (const e of events) { if (!byAt.has(e.at)) byAt.set(e.at, []); byAt.get(e.at).push(e); }
    return [...byAt.entries()].sort((a, b) => b[0] - a[0]).map(([at, list]) => ({
      at, events: list,
      gained: list.filter((e) => e.type === 'gained').length,
      lost: list.filter((e) => e.type === 'lost').length,
      youFollowed: list.filter((e) => e.type === 'you_followed').length,
      youUnfollowed: list.filter((e) => e.type === 'you_unfollowed').length,
      deactivated: list.filter((e) => e.type === 'deactivated').length,
      reactivated: list.filter((e) => e.type === 'reactivated').length,
      renamed: list.filter((e) => e.type === 'renamed').length,
    }));
  }

  // Round axis ticks from 0 up to just above max.
  function niceTicks(max, count) {
    if (!(max > 0)) return [0, 1];
    const raw = max / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    let step = 10 * mag;
    for (const k of [1, 2, 2.5, 5, 10]) { if (raw <= k * mag) { step = k * mag; break; } }
    const ticks = [];
    for (let v = 0; v <= Math.ceil(max / step) * step + 1e-9; v += step) ticks.push(Math.round(v * 1000) / 1000);
    return ticks;
  }

  // Which instagram.com paths are a profile page.
  const RESERVED = new Set(['explore', 'reels', 'reel', 'p', 'stories', 'direct', 'accounts', 'tv', 'igtv', 'your_activity', 'emails', 'about', 'legal', 'press', 'developer', 'developers', 'api', 'challenge', 'nametag', 'ar', 'lite', 'terms', 'privacy', 'web', 'session', 'graphql', 'static', 'oauth', 'locations', 'topics', 'guide', 'guides', 'search', 'directory', 'archive', 'settings', 'ads', 'blog', 'nonprofits', 'consent', 'community', 'notifications', 'help', 'download', 'create', 'login', 'logout', 'signup', 'embed', 'fbsearch', 'linkshim', 's', 'share', 'invites', 'tags']);
  function profileUsername(pathname) {
    const seg = String(pathname || '').split('/').filter(Boolean);
    if (!seg.length) return '';
    let first = seg[0];
    try { first = decodeURIComponent(first); } catch (e) { /* keep as is */ }
    first = first.toLowerCase();
    if (RESERVED.has(first) || !USERNAME.test(first)) return '';
    return first;
  }

  // Only their side of the relationship; the page's own button already shows yours.
  function describeRel(rel) {
    if (rel.followsYou) return { key: 'pillFollows', tone: 'good' };
    if (rel.theyRequested) return { key: 'pillAsked', tone: 'info' };
    return { key: 'pillNot', tone: 'warn' };
  }

  // Usernames out of pasted text or an imported file: plain lists (any separators, with or
  // without @), a JSON array of names or of objects with a username, or an object holding such
  // an array under any key. Lowercased, validated, deduplicated, in first-seen order.
  function parseUsernames(input) {
    const out = [];
    const seen = new Set();
    const push = (v) => {
      if (typeof v !== 'string') return;
      const u = v.trim().replace(/^@/, '').toLowerCase();
      if (USERNAME.test(u) && !seen.has(u)) { seen.add(u); out.push(u); }
    };
    const walk = (v, depth) => {
      if (depth > 4 || v == null) return;
      if (typeof v === 'string') { push(v); return; }
      if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
      if (typeof v === 'object') {
        if (typeof v.username === 'string') { push(v.username); return; }
        if (typeof v.u === 'string') { push(v.u); return; }
        Object.values(v).forEach((x) => walk(x, depth + 1));
      }
    };
    const text = String(input || '');
    const trimmed = text.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try { walk(JSON.parse(trimmed), 0); return out; } catch (e) { /* not JSON after all */ }
    }
    for (const token of text.split(/[\s,;]+/)) push(token);
    return out;
  }

  // Rows of cells to CSV text (RFC 4180 quoting, CRLF lines).
  function toCsv(rows) {
    const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    return rows.map((cells) => cells.map(esc).join(',')).join('\r\n');
  }

  // Account filters for the lists.
  function matchesKind(rec, kind) {
    switch (kind) {
      case 'verified': return !!rec.ver;
      case 'notVerified': return !rec.ver;
      case 'private': return !!rec.priv;
      case 'public': return !rec.priv;
      default: return true;
    }
  }

  // The session tokens instagram.com sends with its own GraphQL writes, read from the page HTML.
  function tokensFromHtml(html) {
    const s = String(html || '');
    const dtsg = (/"DTSGInitialData",\[\],\{"token":"([^"]+)"/.exec(s) || /"dtsg":\{"token":"([^"]+)"/.exec(s) || [])[1];
    const lsd = (/"LSD",\[\],\{"token":"([^"]+)"/.exec(s) || [])[1];
    if (!dtsg || !lsd) return null;
    const revision = (/"client_revision":(\d+)/.exec(s) || [])[1] || '';
    return { fbDtsg: dtsg, lsd, revision };
  }
  // Instagram's checksum of fb_dtsg: "2" followed by the sum of its character codes.
  function jazoest(fbDtsg) {
    let sum = 0;
    for (let i = 0; i < fbDtsg.length; i++) sum += fbDtsg.charCodeAt(i);
    return '2' + sum;
  }
  // How Instagram answered a write (an unfollow): 'blocked' means it refused and we must pause,
  // 'ok' means it accepted (still to be verified), 'failed' covers missing routes, HTML pages and errors.
  function judgeAction(status, data) {
    const obj = data && typeof data === 'object' ? data : null;
    const errorText = obj ? JSON.stringify(obj.errors || obj.error || '') + ' ' + (obj.message || '') + ' ' + (obj.errorSummary || '') : '';
    if (status === 429 || (obj && obj.spam === true) || /feedback_required|checkpoint|action_blocked|try again later|rate limit/i.test(errorText)) return 'blocked';
    if (status >= 200 && status < 300 && obj && !obj.errors && !obj.error && obj.status !== 'fail' && (obj.status === 'ok' || obj.data)) return 'ok';
    return 'failed';
  }
  // The "following" flag inside any answer shape (a REST friendship_status or a GraphQL payload).
  function findFollowing(node, depth) {
    const d = depth || 0;
    if (!node || typeof node !== 'object' || d > 6) return null;
    if (typeof node.following === 'boolean' && ('followed_by' in node || 'outgoing_request' in node || 'is_private' in node || 'incoming_request' in node)) return node.following;
    for (const v of Object.values(node)) { const r = findFollowing(v, d + 1); if (r !== null) return r; }
    return null;
  }

  // Accounts you unfollowed and later followed again: username -> { unfollowedAt, followedAt } of the
  // latest such pair, from the history events (which cover both the panel's actions and what a check noticed).
  function loopsFrom(events) {
    const sorted = (events || []).filter((e) => e && typeof e.u === 'string' && typeof e.at === 'number').slice().sort((a, b) => a.at - b.at);
    const lastUnfollow = new Map(), out = new Map();
    for (const e of sorted) {
      if (e.type === 'you_unfollowed') { lastUnfollow.set(e.u, e.at); out.delete(e.u); }
      else if (e.type === 'you_followed' && lastUnfollow.has(e.u)) { out.set(e.u, { unfollowedAt: lastUnfollow.get(e.u), followedAt: e.at }); lastUnfollow.delete(e.u); }
    }
    return out;
  }
  // Who unfollowed you and when (the latest time), from the history events.
  function lostSince(events) {
    const m = new Map();
    for (const e of events || []) {
      if (!e || e.type !== 'lost' || typeof e.u !== 'string' || typeof e.at !== 'number') continue;
      const prev = m.get(e.u);
      if (prev == null || e.at > prev) m.set(e.u, e.at);
    }
    return m;
  }
  // Accounts you still follow although they unfollowed you, newest departure first.
  function whoLeft(notback, lost) {
    return (notback || []).filter((r) => lost.has(r.u)).map((r) => Object.assign({}, r, { leftAt: lost.get(r.u) })).sort((a, b) => b.leftAt - a.leftAt);
  }
  // Numbers for the stats strip: follow-back rate, change over the last week, best and worst check.
  function computeStats(points, now) {
    const pts = (points || []).filter((p) => p && typeof p.at === 'number').slice().sort((a, b) => a.at - b.at);
    if (!pts.length) return null;
    const last = pts[pts.length - 1];
    const rate = last.following ? Math.round((100 * last.mutual) / last.following) : 0;
    const weekAgo = now - 7 * 86400000;
    let ref = null;
    for (const p of pts) if (p.at <= weekAgo) ref = p; // the newest check that is at least a week old
    if (!ref && pts.length > 1) ref = pts[0];          // short history: compare with the first check
    const week = ref && ref !== last ? { followers: last.followers - ref.followers, following: last.following - ref.following, since: ref.at } : null;
    let best = null, worst = null;
    for (let i = 1; i < pts.length; i++) {
      const delta = pts[i].followers - pts[i - 1].followers;
      if (!best || delta > best.delta) best = { at: pts[i].at, delta };
      if (!worst || delta < worst.delta) worst = { at: pts[i].at, delta };
    }
    return { rate, week, best, worst, checks: pts.length, first: pts[0].at, last: last.at };
  }

  // The logged-in username for a new check: its own, else the one an earlier check of the same account recorded.
  function carryMe(snap, prev) {
    if (snap && typeof snap.me === 'string' && snap.me) return snap.me;
    if (snap && prev && prev.uid && prev.uid === snap.uid && typeof prev.me === 'string') return prev.me;
    return '';
  }

  // What a friendships/show answer says about an action that is about to run. 'go' means do it;
  // anything else is a reason to stop, and 'unknown' means the answer could not be read.
  function preCheck(kind, st) {
    const known = st && typeof st === 'object' && (typeof st.following === 'boolean' || typeof st.followed_by === 'boolean');
    if (!known) return 'unknown';
    if (kind === 'unfollow') {
      if (st.followed_by === true) return 'follows_you';
      if (st.following === false) return 'not_following';
      return st.following === true ? 'go' : 'unknown';
    }
    if (kind === 'follow') {
      if (st.followed_by === false) return 'left';
      if (st.following === true) return 'already';
      if (st.outgoing_request === true) return 'requested';
      return 'go';
    }
    if (kind === 'cancel') {
      if (st.following === true) return 'accepted';
      if (st.outgoing_request === true) return 'go';
      return st.outgoing_request === false ? 'gone' : 'unknown';
    }
    return 'unknown';
  }

  // The log of actions taken from the tool: newest last, capped.
  // Action speeds for unfollow and follow back, one account at a time. Instagram counts actions per hour
  // and per day, so the caps matter more than the gap; safe is the default, the others are a choice.
  const SPEEDS = {
    safe: { minMs: 20000, maxMs: 40000, perHour: 30, perDay: 100 },
    medium: { minMs: 8000, maxMs: 15000, perHour: 60, perDay: 150 },
    fast: { minMs: 3000, maxMs: 5000, perHour: 200, perDay: 200 },
  };
  const speedOf = (name) => (Object.prototype.hasOwnProperty.call(SPEEDS, name) ? SPEEDS[name] : SPEEDS.safe);
  // A random gap between two actions. rand: Math.random, or a test's stand-in.
  const nextGap = (sp, rand) => Math.round(sp.minMs + (sp.maxMs - sp.minMs) * rand());
  // How long until the next action may run, and the reason: { ms, why } with why one of '', 'paused',
  // 'gap', 'hour', 'day'. times: when earlier actions ran; gap: the one drawn after the last (minMs if none).
  function actionWait(times, now, sp, pausedUntil, gap) {
    const day = (times || []).filter((x) => typeof x === 'number' && x > now - 86400000).sort((a, b) => a - b);
    const hour = day.filter((x) => x > now - 3600000);
    const waits = [{ why: 'paused', ms: (pausedUntil || 0) - now }];
    if (day.length) waits.push({ why: 'gap', ms: day[day.length - 1] + (gap == null ? sp.minMs : gap) - now });
    // The cap frees a slot when the oldest of the last perHour (perDay) actions leaves the window.
    if (hour.length >= sp.perHour) waits.push({ why: 'hour', ms: hour[hour.length - sp.perHour] + 3600000 - now });
    if (day.length >= sp.perDay) waits.push({ why: 'day', ms: day[day.length - sp.perDay] + 86400000 - now });
    const top = waits.reduce((a, b) => (b.ms > a.ms ? b : a));
    return top.ms > 0 ? { ms: Math.ceil(top.ms), why: top.why } : { ms: 0, why: '' };
  }
  // Actions left today at this speed.
  const dayLeft = (times, now, sp) => Math.max(0, sp.perDay - (times || []).filter((x) => typeof x === 'number' && x > now - 86400000).length);
  // About how long n actions take from now, with the average gap and stepMs for each action's own requests.
  function batchEstimate(n, sp, times, now, stepMs) {
    const done = (times || []).slice();
    const gap = (sp.minMs + sp.maxMs) / 2;
    let at = now;
    for (let i = 0; i < n; i++) {
      at += actionWait(done, at, sp, 0, gap).ms + (stepMs || 0);
      done.push(at); // an action is recorded once Instagram answered, and the next gap counts from there
    }
    return at - now;
  }

  const UNDO = { unfollow: 'follow', follow: 'unfollow', request: 'cancel', cancel: 'follow' };
  function appendLog(log, entry, cap) {
    const base = Array.isArray(log) ? log.filter((e) => e && typeof e.at === 'number' && typeof e.u === 'string') : [];
    return base.concat([entry]).slice(-(cap || 500));
  }
  function markUndone(log, at, u, when) {
    return (log || []).map((e) => (e && e.at === at && e.u === u ? Object.assign({}, e, { undone: when }) : e));
  }

  // Follow requests you sent, out of Instagram's export (pending_follow_requests.json or its HTML
  // page) or any list of usernames. Each row: { u, ts } with ts in ms or null.
  function parsePending(input) {
    const text = String(input || '');
    const trimmed = text.trim();
    const out = [];
    const seen = new Set();
    const push = (u, ts, id) => {
      const name = String(u || '').trim().replace(/^@/, '').toLowerCase();
      if (!USERNAME.test(name) || seen.has(name)) return;
      seen.add(name);
      const row = { u: name, ts: typeof ts === 'number' && ts > 0 ? (ts < 1e12 ? ts * 1000 : ts) : null };
      if (id && /^\d+$/.test(id)) row.id = id;
      out.push(row);
    };
    const walk = (v, depth) => {
      if (depth > 5 || v == null) return;
      if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
      if (typeof v !== 'object') return;
      if (Array.isArray(v.string_list_data)) {
        // Older files put the username in value; the current following.json only in the title and the link.
        for (const d of v.string_list_data) {
          if (!d) continue;
          const fromHref = typeof d.href === 'string' ? (d.href.match(/instagram\.com\/(?:_u\/)?([^/?#]+)/) || [])[1] : '';
          push(typeof d.value === 'string' && d.value ? d.value : (typeof v.title === 'string' && v.title ? v.title : fromHref), d.timestamp);
        }
        return;
      }
      if (Array.isArray(v.label_values)) {
        // The 2026 export: one entry per account with labelled values and the account id as fbid.
        const lv = v.label_values.find((x) => x && /^username$/i.test(String(x.label || '')));
        if (lv && typeof lv.value === 'string') push(lv.value, v.timestamp, v.fbid != null ? String(v.fbid) : '');
        return;
      }
      if (typeof v.username === 'string') { push(v.username, v.timestamp); return; }
      if (typeof v.u === 'string') { push(v.u, v.ts); return; }
      Object.values(v).forEach((x) => walk(x, depth + 1));
    };
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try { walk(JSON.parse(trimmed), 0); return out; } catch (e) { /* not JSON after all */ }
    }
    if (/<\s*(html|div|a)\b/i.test(trimmed)) {
      // The HTML export: one link per account, the date in the text that follows it.
      const re = /instagram\.com\/(?:_u\/)?([A-Za-z0-9._]{1,30})\/?["'][^>]*>[^<]*<\/a>([\s\S]{0,200}?)(?=<a |$)/g;
      let m;
      while ((m = re.exec(trimmed))) {
        const plain = m[2].replace(/<[^>]+>/g, ' ');
        const found = plain.match(/[A-Z][a-z]{2} \d{1,2}, \d{4}[^,]*(?:,[^,]*)?/);
        const date = found ? Date.parse(found[0].trim()) : NaN;
        push(m[1], isNaN(date) ? null : date);
      }
      if (out.length) return out;
    }
    for (const u of parseUsernames(text)) push(u, null);
    return out;
  }
  // Adds rows to the pending list without duplicates; the earlier date and any known id are kept.
  function mergePending(pending, rows, now) {
    const map = new Map();
    for (const p of pending || []) if (p && typeof p.u === 'string') map.set(p.u, p);
    let added = 0;
    for (const r of rows || []) {
      if (!r || typeof r.u !== 'string') continue;
      const old = map.get(r.u);
      if (!old) { map.set(r.u, { u: r.u, id: r.id || '', name: r.name || '', pic: r.pic || '', priv: r.priv !== false, ts: r.ts || now }); added++; continue; }
      map.set(r.u, Object.assign({}, old, { id: old.id || r.id || '', name: old.name || r.name || '', pic: old.pic || r.pic || '', ts: Math.min(old.ts || now, r.ts || now) }));
    }
    return { pending: [...map.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0)), added };
  }

  // Counts of another account: a short number for a chip, the follow-back odds, a sort and the cache.
  function shortNum(n) {
    n = Number(n || 0);
    if (n >= 1e6) return Math.round(n / 1e5) / 10 + 'M';
    if (n >= 1e4) return Math.round(n / 1e3) + 'K';
    if (n >= 1e3) return Math.round(n / 100) / 10 + 'K';
    return String(n);
  }
  // 'low': follows nobody, or a big account following ten times fewer than follow it. 'good': close to even.
  function followBackOdds(c) {
    if (!c || typeof c.fw !== 'number' || typeof c.fg !== 'number') return '';
    if (c.fg === 0) return 'low';
    const ratio = c.fw / c.fg;
    if (c.fw >= 1000 && ratio >= 10) return 'low';
    if (ratio <= 1.5) return 'good';
    return 'mid';
  }
  // since: optional (username) -> { at } for the 'since' mode, which puts the longest-standing follow first.
  function sortRows(rows, mode, counts, since) {
    const byName = (a, b) => (a.u < b.u ? -1 : a.u > b.u ? 1 : 0);
    const c = (r) => (counts && counts[r.u]) || null;
    const UNKNOWN = -Number.MAX_SAFE_INTEGER; // no date at all: after every dated row
    const key = mode === 'followers' ? (r) => (c(r) ? c(r).fw : -1)
      : mode === 'ratio' ? (r) => (c(r) ? (c(r).fg === 0 ? Infinity : c(r).fw / c(r).fg) : -1)
      : mode === 'since' ? (r) => { const s = typeof since === 'function' ? since(r.u) : null; return s && typeof s.at === 'number' ? -s.at : UNKNOWN; }
      : null;
    const out = rows.slice();
    if (!key) return out.sort(byName);
    return out.sort((a, b) => (key(b) - key(a)) || byName(a, b));
  }
  // Drops stale entries and keeps the newest cap.
  function pruneCounts(counts, now, cap, ttl) {
    const entries = Object.entries(counts && typeof counts === 'object' ? counts : {})
      .filter(([u, v]) => v && typeof v.fw === 'number' && typeof v.fg === 'number' && typeof v.at === 'number' && now - v.at < ttl)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, cap);
    const out = {};
    for (const [u, v] of entries) out[u] = v;
    return out;
  }


  // --- "following since": one date per account. Exact when it comes from Instagram's own export,
  // approximate when a check noticed the change (then it is the check's date, at most one check gap late).
  // dates = { following: { u: { at, x } }, followers: { u: { at, x } }, floor, importedAt }
  // floor: the first check's date; an account that was already there then is "since before" it.
  function emptyDates(floor) { return { following: {}, followers: {}, floor: floor || 0, importedAt: 0 }; }
  function applyDateEvents(dates, events) {
    const d = dates && typeof dates === 'object' ? dates : emptyDates(0);
    const following = Object.assign({}, d.following || {}), followers = Object.assign({}, d.followers || {});
    for (const e of validEvents(events)) {
      if (e.type === 'you_followed') following[e.u] = { at: e.at, x: false };
      else if (e.type === 'you_unfollowed') delete following[e.u];
      else if (e.type === 'gained') followers[e.u] = { at: e.at, x: false };
      else if (e.type === 'lost') delete followers[e.u];
    }
    return { following, followers, floor: d.floor || 0, importedAt: d.importedAt || 0 };
  }
  // Rows from the export ({ u, ts }) replace what the checks guessed; rows without a date are skipped.
  function importDates(dates, rows, kind, now) {
    const d = dates && typeof dates === 'object' ? dates : emptyDates(0);
    const key = kind === 'followers' ? 'followers' : 'following';
    const map = Object.assign({}, d[key] || {});
    let added = 0;
    for (const r of rows || []) {
      if (!r || typeof r.u !== 'string' || typeof r.ts !== 'number' || !(r.ts > 0)) continue;
      map[r.u] = { at: r.ts, x: true };
      added++;
    }
    return { dates: Object.assign({}, d, { [key]: map, importedAt: added ? now : (d.importedAt || 0) }), added };
  }
  // What to show for one account: { at, exact, before }. before: it was already there at the first check.
  function sinceOf(dates, list, u) {
    if (!dates || typeof dates !== 'object') return null;
    const m = dates[list === 'followers' ? 'followers' : 'following'] || {};
    const e = m[u];
    if (e && typeof e.at === 'number') return { at: e.at, exact: !!e.x, before: false };
    if (typeof dates.floor === 'number' && dates.floor > 0) return { at: dates.floor, exact: false, before: true };
    return null;
  }
  // Which list an export file holds: its name says so; otherwise whichever of your lists it overlaps most.
  function guessListKind(name, rows, snap) {
    const n = String(name || '').toLowerCase().split('/').pop(); // the base name: every list sits in followers_and_following/
    if (/^following/.test(n)) return 'following';
    if (/^follower/.test(n)) return 'followers';
    if (!snap || !Array.isArray(snap.following) || !Array.isArray(snap.followers)) return null;
    const fg = new Set(snap.following.map((r) => r.u)), fw = new Set(snap.followers.map((r) => r.u));
    let a = 0, b = 0;
    for (const r of rows || []) { if (r && fg.has(r.u)) a++; if (r && fw.has(r.u)) b++; }
    if (!a && !b) return null;
    return a >= b ? 'following' : 'followers';
  }
  // The list files inside Instagram's export zip (connections/followers_and_following/).
  const EXPORT_LIST = /(^|\/)(following|followers(_\d+)?)\.(json|html)$/i;
  function exportListEntries(entries) {
    return (entries || []).filter((e) => e && typeof e.name === 'string' && EXPORT_LIST.test(e.name) && !/(^|\/)__MACOSX\//.test(e.name));
  }
  // One export file by its base name, the json one when both json and html exist.
  function pickExportEntry(entries, kind) {
    const re = new RegExp('(^|/)' + kind + '\\.(json|html?)$', 'i');
    const hits = (entries || []).filter((e) => e && typeof e.name === 'string' && re.test(e.name) && !/(^|\/)__MACOSX\//.test(e.name));
    return hits.find((e) => /\.json$/i.test(e.name)) || hits[0] || null;
  }
  // A zip is read from its end: the end record points at the central directory, which lists every entry
  // and where its local header sits. Three small pieces, so a page can read a large export through
  // File.slice without loading the media inside it. No ZIP64.
  const u8 = (bytes) => (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  // tail: the last bytes of the file (up to 64 KB + 22). Offsets count from the start of the file.
  function zipFindEocd(tail, fileSize) {
    const b = u8(tail);
    const n = b.length;
    if (n < 22) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) {
      if (dv.getUint32(i, true) !== 0x06054b50) continue;
      const out = { count: dv.getUint16(i + 10, true), cdSize: dv.getUint32(i + 12, true), cdOffset: dv.getUint32(i + 16, true) };
      const total = typeof fileSize === 'number' ? fileSize : n;
      return out.cdOffset + out.cdSize <= total ? out : null;
    }
    return null;
  }
  // cd: the central directory bytes. Returns [{ name, method, size, csize, lho }].
  function zipCentral(cd, count) {
    const b = u8(cd);
    const n = b.length;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const utf8 = new TextDecoder('utf-8');
    const out = [];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      if (p + 46 + nlen > n) break;
      out.push({ name: utf8.decode(b.subarray(p + 46, p + 46 + nlen)), method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), size: dv.getUint32(p + 24, true), lho: dv.getUint32(p + 42, true) });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }
  // lh: the 30 bytes of a local header. How far past the header's start the data begins, or -1.
  function zipDataStart(lh) {
    const b = u8(lh);
    if (b.length < 30) return -1;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (dv.getUint32(0, true) !== 0x04034b50) return -1;
    return 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
  }
  // The entries of a whole zip held in memory, with the raw bytes attached.
  function zipEntries(bytes) {
    const b = u8(bytes);
    const e = zipFindEocd(b.subarray(Math.max(0, b.length - 65557)), b.length);
    if (!e) return [];
    const out = [];
    for (const c of zipCentral(b.subarray(e.cdOffset, e.cdOffset + e.cdSize), e.count)) {
      const at = zipDataStart(b.subarray(c.lho, c.lho + 30));
      if (at < 0 || c.lho + at + c.csize > b.length) continue;
      out.push(Object.assign({}, c, { data: b.subarray(c.lho + at, c.lho + at + c.csize) }));
    }
    return out;
  }
  // The text of one entry: stored ones as they are, deflated ones through the platform's decoder.
  async function zipText(entry) {
    if (!entry || !entry.data) return '';
    if (entry.method === 0) return new TextDecoder('utf-8').decode(entry.data);
    if (entry.method !== 8 || typeof DecompressionStream !== 'function') throw new Error('unsupported zip entry');
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(entry.data.slice());
    w.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder('utf-8').decode(buf);
  }
  // Reads entries out of a zip File or Blob through slice, so the media inside a big export is never loaded.
  // pick: which entries to read, the list files when not given. Returns [{ name, text }], or null for no zip.
  async function zipReadFile(file, pick) {
    const bytes = async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
    const size = file.size;
    const e = zipFindEocd(await bytes(Math.max(0, size - 65557), size), size);
    if (!e) return null;
    const out = [];
    for (const c of (pick || exportListEntries)(zipCentral(await bytes(e.cdOffset, e.cdOffset + e.cdSize), e.count))) {
      const at = zipDataStart(await bytes(c.lho, c.lho + 30));
      if (at < 0) continue;
      out.push({ name: c.name, text: await zipText({ method: c.method, data: await bytes(c.lho + at, c.lho + at + c.csize) }) });
    }
    return out;
  }

  // --- profile pictures. Instagram hands out picture links on ISP-specific cache hosts
  // (instagram.fXXX-N.fna.fbcdn.net) that only answer from inside that network, so a phone that moves to
  // another network, or ran the check on another one, gets broken pictures while the site itself (which
  // mints fresh links on every page) looks fine. The generic host serves the same path with the same
  // signature. Returns the links to try, in order: the generic host first for a cache-host link.
  const GENERIC_PIC_HOST = 'scontent.cdninstagram.com';
  function picCandidates(url) {
    if (typeof url !== 'string' || !url) return [];
    let u;
    try { u = new URL(url); } catch (e) { return [url]; }
    if (u.protocol !== 'https:') return [url];
    const generic = new URL(url);
    generic.host = GENERIC_PIC_HOST;
    const g = generic.toString();
    if (g === url) return [url];
    return /\.fna\.fbcdn\.net$/i.test(u.host) ? [g, url] : [url, g];
  }

  // --- automatic check: on when the setting says so, the last check is older than maxAgeMs (or there is
  // none), nothing runs, Instagram has not asked for a pause, and it has not already run on this page.
  function shouldAutoCheck(s) {
    if (!s || !s.enabled || s.running || s.ranAlready) return false;
    if (typeof s.cooldownUntil === 'number' && s.now < s.cooldownUntil) return false;
    if (!s.lastAt) return true;
    return s.now - s.lastAt >= s.maxAgeMs;
  }
  // The app exists to check by itself; in a browser the user may be on Instagram for other reasons.
  const autoCheckDefault = (host) => host === 'android';

  // --- update notice: the latest GitHub release against what runs here.
  function compareVersions(a, b) {
    const parse = (v) => String(v || '').trim().replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
    const pa = parse(a), pb = parse(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return 0;
  }
  // rel: the releases/latest object from GitHub's API. cur: { host, script, app }. The Android app compares its
  // APK version with the tag; the extension compares the script version the release notes carry.
  function parseRelease(rel, cur) {
    if (!rel || typeof rel !== 'object' || typeof rel.tag_name !== 'string' || rel.draft || rel.prerelease) return null;
    const tag = rel.tag_name.trim();
    if (!/^v?\d+\.\d+\.\d+$/.test(tag)) return null;
    const m = String(rel.body || '').match(/Script version (\d+\.\d+\.\d+)/i);
    const script = m ? m[1] : '';
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const find = (re) => {
      const a = assets.find((x) => x && typeof x.name === 'string' && re.test(x.name) && typeof x.browser_download_url === 'string');
      return a ? a.browser_download_url : '';
    };
    const out = { tag, version: tag.replace(/^v/i, ''), script, url: typeof rel.html_url === 'string' ? rel.html_url : '', apk: find(/\.apk$/i), ext: find(/extension.*\.zip$/i), newer: false, get: '' };
    const host = cur && cur.host;
    if (host === 'android') { out.newer = !!cur.app && compareVersions(out.version, cur.app) > 0; out.get = out.apk || out.url; }
    else if (host === 'extension') { out.newer = !!script && !!cur.script && compareVersions(script, cur.script) > 0; out.get = out.ext || out.url; }
    return out;
  }

  // Accounts that unfollowed you after since and have not come back: the number on the toolbar icon.
  function unseenLost(events, since) {
    const lost = new Set();
    for (const e of validEvents(events)) {
      if (e.at <= since) continue;
      if (e.type === 'lost') lost.add(e.u); else if (e.type === 'gained' || e.type === 'reactivated') lost.delete(e.u);
    }
    return lost.size;
  }
  // What is left of an interrupted automatic unfollow, in its order: only accounts still in "don't follow you
  // back" and not protected since. A queue older than a week is forgotten.
  const QUEUE_TTL_MS = 7 * 86400000;
  function queueRows(queue, notback, white, now) {
    if (!queue || !Array.isArray(queue.us) || !(now - queue.at < QUEUE_TTL_MS)) return [];
    const by = new Map((notback || []).map((r) => [r.u, r]));
    return [...new Set(queue.us)].map((u) => by.get(u)).filter((r) => r && r.id && !(white && white[r.u]));
  }

  // --- health: which of Instagram's requests stopped working the way this version expects.
  // health = { version, hide, parts: { part: { n, since, code } }, recent: [{ at, part, route, status, code, keys }] }
  // Only what says "changed" is recorded: rate limits, logins, network and server errors pass by themselves.
  const HEALTH_PARTS = ['account', 'following', 'followers', 'relationship', 'profile', 'unfollow', 'follow', 'cancel'];
  const HEALTH_CODES = ['missing', 'refused', 'unreadable', 'shape', 'empty', 'tokens', 'ignored'];
  const HEALTH_BROKEN = 2, HEALTH_RECENT = 12;
  // A stored record, or a fresh one when another version wrote it: the new version may be the fix.
  function healthFrom(raw, version) {
    const h = raw && typeof raw === 'object' && raw.version === version ? raw : {};
    const parts = {};
    for (const k of HEALTH_PARTS) {
      const x = h.parts && h.parts[k];
      if (x && x.n > 0 && typeof x.since === 'number' && HEALTH_CODES.includes(x.code)) parts[k] = { n: x.n, since: x.since, code: x.code };
    }
    return { version, hide: typeof h.hide === 'string' ? h.hide : '', parts, recent: Array.isArray(h.recent) ? h.recent.filter((r) => r && HEALTH_PARTS.includes(r.part)).slice(-HEALTH_RECENT) : [] };
  }
  // One answer. code '' means it was as expected. sure: a single one is proof (the answer was about your own
  // account); otherwise it takes two in a row, since one account can be odd by itself. d: { route, status, data }.
  function healthNote(h, part, code, sure, now, d) {
    const parts = Object.assign({}, h.parts), old = parts[part];
    if (!code) {
      if (!old) return h;
      delete parts[part];
      return Object.assign({}, h, { parts });
    }
    parts[part] = { n: (old ? old.n : 0) + (sure ? HEALTH_BROKEN : 1), since: old ? old.since : now, code };
    const x = d || {};
    return Object.assign({}, h, { parts, recent: h.recent.concat([{ at: now, part, route: x.route || part, status: x.status || 0, code, keys: knownKeys(x.data) }]).slice(-HEALTH_RECENT) });
  }
  const brokenParts = (h) => HEALTH_PARTS.filter((k) => h.parts[k] && h.parts[k].n >= HEALTH_BROKEN);
  // The field names of an answer say what changed, but a name we do not know could be anything, even a username,
  // so those are only counted.
  const KNOWN_KEYS = new Set(['users', 'user', 'data', 'status', 'message', 'errors', 'error', 'error_type', 'errorSummary', 'spam', 'items', 'edges', 'page_info', 'next_max_id', 'has_more', 'big_list', 'page_size', 'friendship_status', 'following', 'followed_by', 'outgoing_request', 'incoming_request', 'is_private', 'follower_count', 'following_count', 'username', 'extensions', 'xdt_api__v1__friendships__destroy__target_user_id']);
  function knownKeys(data) {
    if (Array.isArray(data)) return '[array]';
    if (!data || typeof data !== 'object') return data == null ? '' : typeof data;
    const all = Object.keys(data), known = all.filter((k) => KNOWN_KEYS.has(k)).sort();
    return known.concat(all.length > known.length ? ['+' + (all.length - known.length) + ' other'] : []).join(',');
  }
  // What the user may send. No usernames, ids, counts, message texts or tokens go in.
  function healthReport(h, env, now) {
    const ua = String(env.ua || ''), chrome = /Chrome\/(\d+)/.exec(ua), fox = /Firefox\/(\d+)/.exec(ua);
    const day = (ms) => new Date(ms).toISOString().slice(0, 10);
    const lines = ['Follow Back Checker ' + (h.version || '?') + ' (' + env.host + ')',
      'Browser: ' + (chrome ? 'Chromium ' + chrome[1] : fox ? 'Firefox ' + fox[1] : 'other') + (/Android/.test(ua) ? ', Android' : ''),
      'Date: ' + day(now), '', 'Not working:'];
    const bad = brokenParts(h);
    for (const k of bad) lines.push('- ' + k + ': ' + h.parts[k].code + ', since ' + day(h.parts[k].since));
    if (!bad.length) lines.push('- nothing noticed');
    if (h.recent.length) lines.push('', 'Recent unexpected answers:');
    for (const r of h.recent) lines.push('- ' + day(r.at) + ' ' + r.part + '/' + r.route + ' HTTP ' + r.status + ' ' + r.code + (r.keys ? ' [' + r.keys + ']' : ''));
    return lines.join('\n');
  }
  // The shapes this version reads.
  const SHAPES = {
    list: (j) => !!j && Array.isArray(j.users) && (!j.users.length || j.users.some((u) => { const r = normalizeUser(u); return r && r.id; })),
    account: (j) => !!(j && j.user && typeof j.user.follower_count === 'number' && typeof j.user.following_count === 'number'),
    relationship: (j) => !!j && typeof j.following === 'boolean' && typeof j.followed_by === 'boolean',
    search: (j) => !!j && Array.isArray(j.users),
  };

  // --- backup: everything kept for one logged-in account, in one JSON file.
  const BACKUP = { app: 'follow-back-checker', v: 1 };
  function buildBackup(b) {
    return JSON.stringify({ app: BACKUP.app, kind: 'backup', v: BACKUP.v, version: b.version || '', at: b.at, uid: b.uid, me: b.me || '', data: b.data });
  }
  // Reads a backup for the account uid. Every field is rebuilt from what is expected of it, so a damaged or
  // edited file cannot put anything else in storage. { ok: false, why: 'bad' | 'other' | 'newer' } when refused.
  function parseBackup(text, uid, now) {
    let j = null;
    try { j = JSON.parse(String(text || '').replace(/^\uFEFF/, '')); } catch (e) { j = null; }
    if (!j || j.app !== BACKUP.app || j.kind !== 'backup' || !j.data || typeof j.data !== 'object') return { ok: false, why: 'bad' };
    if (typeof j.v !== 'number' || j.v > BACKUP.v) return { ok: false, why: 'newer' };
    if (!uid || String(j.uid) !== String(uid)) return { ok: false, why: 'other', me: str(j.me) };
    const d = j.data, acct = obj(d.acct), hist = obj(d.hist), dates = obj(d.dates), act = obj(d.actions), prefs = obj(d.prefs);
    const last = cleanSnap(acct.last, uid);
    if (!last) return { ok: false, why: 'bad' };
    const events = rowsOf(hist.events, (e) => (time(e.at) && EVENT_TYPES.has(e.type) ? Object.assign({ at: e.at, type: e.type, u: e.u, name: str(e.name), priv: !!e.priv }, isName(e.from) ? { from: e.from } : {}) : null));
    const points = (Array.isArray(hist.points) ? hist.points : []).filter((p) => p && ['at', 'following', 'followers', 'mutual', 'notback'].every((k) => Number.isFinite(p[k])))
      .map((p) => ({ at: p.at, following: p.following, followers: p.followers, mutual: p.mutual, notback: p.notback }));
    const dateMap = (m) => mapOf(m, isName, (v) => (v && time(v.at) ? { at: v.at, x: !!v.x } : null));
    const data = {
      acct: { last, prev: slimSnap(cleanSnap(acct.prev, uid)) },
      hist: hist.points || hist.events ? { points: points.sort((a, b) => a.at - b.at), events: events.sort((a, b) => a.at - b.at) } : null,
      done: mapOf(d.done, (k) => /^(notback|fans|mutual):/.test(k) && isName(k.slice(k.indexOf(':') + 1)), (v) => (v ? 1 : null)),
      white: mapOf(d.white, isName, (v) => (v ? 1 : null)),
      log: rowsOf(d.log, (e) => (time(e.at) && hasOwn(UNDO, e.type) ? Object.assign({ at: e.at, type: e.type }, account(e), time(e.undone) ? { undone: e.undone } : {}, time(e.undoOf) ? { undoOf: e.undoOf } : {}) : null)),
      pending: rowsOf(d.pending, (p) => Object.assign(account(p), { ts: time(p.ts) ? p.ts : now })),
      dates: d.dates ? { following: dateMap(dates.following), followers: dateMap(dates.followers), floor: time(dates.floor) ? dates.floor : 0, importedAt: time(dates.importedAt) ? dates.importedAt : 0 } : null,
      actions: { times: (Array.isArray(act.times) ? act.times : []).filter((x) => time(x) && x <= now), pausedUntil: time(act.pausedUntil) ? Math.min(act.pausedUntil, now + 86400000) : 0, warned: !!act.warned },
      counts: mapOf(d.counts, isName, (v) => (v && Number.isFinite(v.fw) && Number.isFinite(v.fg) && time(v.at) ? { fw: v.fw, fg: v.fg, at: v.at } : null)),
      prefs: Object.assign({}, prefs.lang === 'ar' || prefs.lang === 'en' ? { lang: prefs.lang } : {}, hasOwn(SPEEDS, prefs.speed) ? { speed: prefs.speed } : {}, typeof prefs.autoCheck === 'boolean' ? { autoCheck: prefs.autoCheck } : {}),
    };
    return { ok: true, at: time(j.at) ? j.at : 0, me: str(j.me), data };
  }
  const EVENT_TYPES = new Set(['gained', 'lost', 'you_followed', 'you_unfollowed', 'deactivated', 'reactivated', 'renamed']);
  const hasOwn = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const str = (v) => (typeof v === 'string' ? v.slice(0, 300) : '');
  const time = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const isName = (v) => typeof v === 'string' && USERNAME.test(v) && v !== '__proto__';
  const account = (r) => ({ u: r.u, id: /^\d+$/.test(r.id) ? String(r.id) : '', name: str(r.name), priv: !!r.priv, pic: typeof r.pic === 'string' && /^https:\/\//.test(r.pic) ? r.pic : '' });
  const rowsOf = (rows, make) => (Array.isArray(rows) ? rows : []).filter((r) => r && isName(r.u)).map(make).filter(Boolean);
  function mapOf(m, okKey, make) {
    const out = {};
    for (const [k, v] of Object.entries(obj(m))) { const x = okKey(k) ? make(v) : null; if (x != null) out[k] = x; }
    return out;
  }
  function cleanSnap(s, uid) {
    if (!isSnap(s) || !time(s.at)) return null;
    const rows = (list) => rowsOf(list, (r) => Object.assign(account(r), { ver: !!r.ver }, r.unsure ? { unsure: true } : {}));
    const n = (v) => (Number.isFinite(v) ? v : null);
    const t = obj(s.totals), p = obj(s.partial);
    const part = (x) => (x && Number.isFinite(x.got) && Number.isFinite(x.total) ? { got: x.got, total: x.total } : null);
    const partial = Object.assign({}, part(p.following) ? { following: part(p.following) } : {}, part(p.followers) ? { followers: part(p.followers) } : {});
    return { at: s.at, uid: String(uid), me: str(s.me), totals: { following: n(t.following), followers: n(t.followers), me: str(t.me) }, partial: Object.keys(partial).length ? partial : null, unsure: n(s.unsure) || 0, following: rows(s.following), followers: rows(s.followers) };
  }
  // Two records of the actions taken: every action of both, the later pause. A restore cannot win back quota.
  function mergeActions(a, b, now) {
    const x = obj(a), y = obj(b);
    const times = [...new Set([].concat(x.times || [], y.times || []))].filter((v) => time(v) && v > now - 86400000).sort((p, q) => p - q);
    return { times, pausedUntil: Math.max(Number(x.pausedUntil) || 0, Number(y.pausedUntil) || 0), warned: !!(x.warned || y.warned) };
  }
  // The counts cache of two tabs, or of a backup: the newer answer per account.
  function mergeCounts(a, b) {
    const out = Object.assign({}, obj(a));
    for (const [u, v] of Object.entries(obj(b))) if (v && (!out[u] || v.at > out[u].at)) out[u] = v;
    return out;
  }

  return { healthFrom, healthNote, brokenParts, knownKeys, healthReport, SHAPES, unseenLost, queueRows, renamesBetween, renameRows, renameSnap, renameKeys, renameEvents, unifyNames, missingRows, settleMissing, buildBackup, parseBackup, mergeActions, mergeCounts, pickExportEntry, picCandidates, emptyDates, applyDateEvents, importDates, sinceOf, guessListKind, exportListEntries, zipFindEocd, zipCentral, zipDataStart, zipEntries, zipText, zipReadFile, shouldAutoCheck, autoCheckDefault, compareVersions, parseRelease, loopsFrom, carryMe, preCheck, SPEEDS, speedOf, nextGap, actionWait, dayLeft, batchEstimate, shortNum, followBackOdds, sortRows, pruneCounts, UNDO, appendLog, markUndone, parsePending, mergePending, num, plural, pct, normalizeUser, derive, diff, isSnap, slimSnap, pointFrom, eventsFrom, appendHistory, groupEvents, niceTicks, RESERVED, profileUsername, describeRel, parseUsernames, toCsv, matchesKind, tokensFromHtml, jazoest, judgeAction, findFollowing, lostSince, whoLeft, computeStats, goneSet, reactivations, reclassifyEvents };
});
