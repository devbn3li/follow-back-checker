// --- the page guards, the constants, language, formatting, errors and timing
if (window.top !== window) return;
if (window.__fbcLoaded) {
  // A bookmarklet tapped again opens the panel; every other host just skips the second injection.
  if (window.FBC_HOST === 'bookmarklet' && typeof window.__fbcToggle === 'function') window.__fbcToggle();
  return;
}
const CORE = window.FBC_CORE, I18N = window.FBC_I18N;
if (!CORE || !I18N) return;
window.__fbcLoaded = true;
const { num, plural, pct, normalizeUser, derive, diff, isSnap, slimSnap, pointFrom, eventsFrom, appendHistory, groupEvents, niceTicks, profileUsername, describeRel, parseUsernames, toCsv, matchesKind, tokensFromHtml, jazoest, judgeAction, findFollowing, lostSince, whoLeft, computeStats, loopsFrom, carryMe, preCheck, UNDO, appendLog, markUndone, parsePending, mergePending, SPEEDS, speedOf, nextGap, actionWait, dayLeft, batchEstimate, shortNum, followBackOdds, sortRows, pruneCounts, goneSet, reactivations, reclassifyEvents, picCandidates, emptyDates, applyDateEvents, importDates, sinceOf, guessListKind, zipReadFile, shouldAutoCheck, autoCheckDefault, parseRelease, pickExportEntry, renamesBetween, renameRows, renameSnap, renameKeys, renameEvents, unifyNames, missingRows, settleMissing, buildBackup, parseBackup, mergeActions, mergeCounts, unseenLost, queueRows, healthFrom, healthNote, brokenParts, healthReport, SHAPES } = CORE;
const CSS = typeof FBC_CSS === 'string' ? FBC_CSS : '';
const HOST = typeof window.FBC_HOST === 'string' ? window.FBC_HOST : 'extension';
const MOBILE = HOST === 'android' || (window.innerWidth < 700 && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));
// The script's own version: the extension reads its manifest, the bundles carry what the build stamped in.
const SCRIPT_VERSION = (() => { try { return chrome.runtime.getManifest().version; } catch (e) { return typeof window.FBC_VERSION === 'string' ? window.FBC_VERSION : ''; } })();
// The Android app's bridge (window.FollowCheckHost), when running inside it.
const hostApp = () => (HOST === 'android' && window.FollowCheckHost ? window.FollowCheckHost : null);

// Instagram web internals. If Instagram changes its site, these are the lines to revisit.
const API = {
  appId: '936619743392459',
  asbdId: '129477',
  pageSize: 200,
  info: (id) => `/api/v1/users/${id}/info/`,
  following: (id, maxId, count, order) => `/api/v1/friendships/${id}/following/?count=${count || API.pageSize}` + (order ? `&order=${order}` : '') + (maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''),
  followers: (id, maxId, count, order) => `/api/v1/friendships/${id}/followers/?count=${count || API.pageSize}&search_surface=follow_list_page` + (order ? `&order=${order}` : '') + (maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''),
  friendship: (id) => `/api/v1/friendships/show/${id}/`,
};
// Pause between page requests, and the back-off when Instagram answers "wait a few minutes".
const PACE = { minDelayMs: 1200, jitterMs: 1600, rateLimitWaitMs: 90000, rateLimitRetries: 2, longPauseEvery: 15, longPauseMs: 10000 };
// How many "follow you, not followed back" accounts are double-checked one by one after a check.
const VERIFY_MAX = 20;
// How many accounts missing from an incomplete list are asked about in one check; the rest wait for the next.
const MISSING_MAX = 30;
// Unfollow: one account per tap, confirmed, spaced out, capped, verified, and paused when Instagram objects.
// docId is the persisted GraphQL query behind instagram.com's own Unfollow button; Instagram rotates it now
// and then. The older REST route is tried first and needs no such id.
// The gap and the hourly and daily caps come from the speed chosen in Settings (core's SPEEDS).
const ACT = { blockPauseMs: 2 * 60 * 60 * 1000, rateLimitPauseMs: 30 * 60 * 1000, docId: '27789106940691111', friendlyName: 'usePolarisUnfollowMutation' };

// --- language and formatting
let lang = String(navigator.language || '').toLowerCase().startsWith('ar') ? 'ar' : 'en';
function t(key, vars) {
  const dict = I18N[lang] || I18N.en;
  let v = dict[key];
  if (v == null) v = I18N.en[key];
  if (typeof v === 'function') return v(vars || {});
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
}
const locale = () => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US');
const fmtDT = (ms) => new Date(ms).toLocaleString(locale(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtMD = (ms) => new Date(ms).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
const fmtT = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
const fmtWhen = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? fmtT(ms) : fmtMD(ms));
const cookie = (name) => {
  const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : '';
};

// Build elements without innerHTML, so a strict page CSP or Trusted Types cannot block the panel.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'value') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(typeof kid === 'object' && kid.nodeType ? kid : String(kid));
  }
  return el;
}

// --- errors and timing
class Cancelled extends Error { constructor() { super('Cancelled'); this.name = 'Cancelled'; } }
class RateLimited extends Error { constructor(m) { super(m); this.name = 'RateLimited'; } }
class AuthError extends Error { constructor(m) { super(m); this.name = 'AuthError'; } }
class Changed extends Error { constructor() { super(t('errChanged')); this.name = 'Changed'; } }
class NotFound extends Error { constructor(m) { super(m); this.name = 'NotFound'; } }
function sleep(ms, ctl) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (ctl && ctl.cancelled) { reject(new Cancelled()); return; }
      const left = ms - (Date.now() - start);
      if (left <= 0) { resolve(); return; }
      setTimeout(tick, Math.min(200, left));
    };
    tick();
  });
}
async function countdown(ms, onTick, ctl) {
  const end = Date.now() + ms;
  for (;;) {
    const left = end - Date.now();
    if (left <= 0) return;
    onTick(Math.ceil(left / 1000));
    await sleep(Math.min(1000, left), ctl);
  }
}
