// Runs the panel in Chromium against a mocked instagram.com. Nothing here talks to Instagram: every request is
// answered below, and one that leaves the mock fails the test.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const EXT = path.join(root, 'extension');
const SITE = 'https://www.instagram.com/';
const ME = '9';
const H = '#fbc-host ';

const user = (username, id, extra) => Object.assign({ pk: String(id), username, full_name: username.toUpperCase(), is_private: false }, extra);
const users = (prefix, n, from) => Array.from({ length: n }, (_, i) => user(prefix + String(i).padStart(3, '0'), from + i));

// Instagram as the panel sees it. A test changes these fields to change what Instagram answers.
function instagram(init) {
  return Object.assign({
    following: [], followers: [],
    hidden: [],        // ids left out of the lists although the follow is still there
    deactivated: [],   // ids out of the lists, whose own page is a 404
    privateIds: [],    // following one of these sends a request
    requested: [],
    refuse: 0,         // an HTTP status for every API request
    noAnswer: [],      // ids whose friendships/show fails
    restUnfollow: 'ok', // 'ok' | 'missing' (the old route is gone) | 'blocked'
    change: null,      // (method, path) => an answer in place of the usual one, for a change on Instagram's side
    log: [], posts: [], strays: [],
  }, init);
}
function answer(S, method, url, body) {
  const p = url.pathname, json = (data, status) => ({ status: status || 200, contentType: 'application/json', body: JSON.stringify(data) });
  if (!p.startsWith('/api/') && !p.startsWith('/web/')) {
    const tokens = '{"x":["DTSGInitialData",[],{"token":"dtsg-token"},1],"y":["LSD",[],{"token":"lsd-token"},2]}';
    return { status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>mock</title><body><script type="application/json">' + tokens + '</script>' + (S.pageScript || '') };
  }
  S.log.push(method + ' ' + p);
  if (method === 'POST') S.posts.push({ path: p, body });
  const changed = S.change && S.change(method, p);
  if (changed) return json(changed.data || {}, changed.status);
  if (S.refuse) return json({ message: 'refused' }, S.refuse);
  const show = (id) => ({ following: S.following.some((r) => r.pk === id), followed_by: S.followers.some((r) => r.pk === id), outgoing_request: S.requested.includes(id) });
  const drop = (id) => { S.following = S.following.filter((r) => r.pk !== id); };
  let m;
  if ((m = p.match(/^\/api\/v1\/users\/(\d+)\/info\/$/))) {
    if (S.deactivated.includes(m[1])) return json({}, 404);
    return json({ user: m[1] === ME ? { username: 'me', following_count: S.following.length, follower_count: S.followers.length } : { username: 'x', follower_count: 10, following_count: 10 } });
  }
  if ((m = p.match(/^\/api\/v1\/friendships\/9\/(following|followers)\/$/))) return json({ users: S[m[1]].filter((r) => !S.hidden.includes(r.pk) && !S.deactivated.includes(r.pk)) });
  if ((m = p.match(/^\/api\/v1\/friendships\/show\/(\d+)\/$/))) return S.noAnswer.includes(m[1]) ? json({}, 500) : json(show(m[1]));
  if ((m = p.match(/^\/api\/v1\/friendships\/destroy\/(\d+)\/$/))) {
    if (S.restUnfollow === 'blocked') return json({ message: 'feedback_required', spam: true, status: 'fail' }, 400);
    if (S.restUnfollow === 'missing') return { status: 404, contentType: 'text/html', body: 'not found' };
    drop(m[1]);
    return json({ status: 'ok', friendship_status: show(m[1]) });
  }
  if ((m = p.match(/^\/api\/v1\/friendships\/create\/(\d+)\/$/))) {
    if (S.privateIds.includes(m[1])) S.requested.push(m[1]); else S.following.push(S.followers.find((r) => r.pk === m[1]));
    return json({ status: 'ok', friendship_status: show(m[1]) });
  }
  if (p === '/api/graphql') {
    const id = JSON.parse(new URLSearchParams(body).get('variables')).target_user_id;
    drop(id);
    return json({ data: { ok: true } });
  }
  S.strays.push(method + ' ' + url.href);
  return json({}, 404);
}

// host: 'extension' (the real one, loaded in Chromium) or 'page' (the built bundle put in the page, for the
// userscript and the app). storage: the extension's storage before the first page opens.
async function launch(S, opts) {
  const o = Object.assign({ host: 'extension', storage: {}, loggedIn: true }, opts);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fbc-e2e-'));
  const args = o.host === 'extension' ? ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT] : [];
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 1200, height: 800 }, locale: 'en-US', args });
  const errors = [];
  const end = async () => {
    await ctx.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    if (o.loggedIn) await ctx.addCookies([{ name: 'ds_user_id', value: ME, url: SITE }, { name: 'csrftoken', value: 'csrf', url: SITE }]);
    await ctx.route('**/*', (route) => {
      const req = route.request(), url = new URL(req.url());
      if (url.protocol === 'chrome-extension:' || url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
      if (url.origin + '/' !== SITE) { S.strays.push(req.method() + ' ' + url.href); return route.abort(); }
      return route.fulfill(answer(S, req.method(), url, req.postData() || ''));
    });
    let sw = null;
    if (o.host === 'extension') {
      sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
      // The update check runs in the service worker, out of the mock's reach: it is marked as done today, and one
      // that runs anyway is only counted.
      await sw.evaluate(() => { self.asked = 0; self.fetch = () => { self.asked++; return Promise.reject(new Error('no network in tests')); }; });
      const ui = Object.assign({ lang: 'en', speed: 'fast', upd: { at: Date.now(), seen: '', rel: null } }, o.ui);
      await sw.evaluate((data) => chrome.storage.local.set(data), Object.assign({ 'fbc.ui': ui }, o.storage));
    }
    const t = {
      ctx, S,
      get: (key) => sw.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k]), key),
      set: (data) => sw.evaluate((d) => chrome.storage.local.set(d), data),
      updateLookups: () => sw.evaluate(() => self.asked),
      badge: () => sw.evaluate(() => chrome.action.getBadgeText({})),
      // A tab on the mock with the panel open.
      open: async (closed) => {
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(String(e && e.stack || e)));
        await page.goto(SITE);
        await page.locator(H + '.fab').waitFor();
        const p = panel(page);
        if (!closed) await p.show();
        return p;
      },
      // Waits until fn() is truthy; the panel works in the background, so tests wait for the outcome.
      until: async (fn, what) => {
        const limit = Date.now() + 25000;
        for (;;) {
          const v = await fn();
          if (v) return v;
          if (Date.now() > limit) throw new Error('timed out waiting for ' + (what || fn));
          await new Promise((r) => setTimeout(r, 50));
        }
      },
    };
    return Object.assign(t, { end, errors });
  } catch (e) { await end(); throw e; }
}

function panel(page) {
  const el = (css) => page.locator(H + css);
  const button = (name) => page.locator(H.trim()).getByRole('button', { name, exact: typeof name === 'string' });
  const row = (u) => el('.row').filter({ has: page.getByRole('link', { name: '@' + u + '↗', exact: true }) });
  return {
    page, el, button, row,
    show: () => el('.fab').click(),
    handles: async () => (await el('.results > .list .handle').allTextContents()).map((s) => s.replace(/[@↗]/g, '')),
    // An entry of the More menu.
    more: async (name) => { await button('More').click(); await button(name).click(); },
    toast: (text) => el('.toast').filter({ hasText: text }).waitFor(),
    confirm: () => el('.modal .btn.primary').click(),
    // The two taps of a row's action button.
    tapTwice: async (u, name) => {
      await row(u).getByRole('button', { name, exact: true }).click();
      await row(u).getByRole('button', { name: 'Sure? Tap again' }).click();
    },
  };
}

// The lists as an earlier check stored them, so a test does not have to run one.
function checked(S, extra) {
  const rec = (r) => ({ u: r.username, id: r.pk, name: r.full_name, priv: r.is_private, ver: false, pic: '' });
  const at = Date.now() - 3600000;
  const last = { at, uid: ME, me: 'me', totals: {}, partial: null, following: S.following.map(rec), followers: S.followers.map(rec) };
  return Object.assign({
    'fbc.acct.9': { last, prev: null },
    'fbc.hist.9': { points: [{ at, following: S.following.length, followers: S.followers.length, mutual: 0, notback: 0 }], events: [] },
    'fbc.actions.9': { times: [], pausedUntil: 0, warned: true },
    'fbc.seen.9': at,
  }, extra);
}

// One browser per test. Whatever the test, the panel must not throw and nothing may leave the mock.
function scenario(test, name, S, opts, run) {
  test(name, { timeout: 60000 }, async () => {
    const t = await launch(S, typeof opts === 'function' ? opts() : opts);
    try {
      await run(t);
      assert.deepEqual(t.errors, [], 'errors in the page');
      assert.deepEqual(S.strays, [], 'requests outside the mock');
    } finally { await t.end(); }
  });
}

module.exports = { root, H, ME, SITE, user, users, instagram, checked, scenario };
