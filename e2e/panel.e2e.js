'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, user, users, instagram, checked, scenario } = require('./harness.js');

{
  const S = instagram({ following: users('nb', 250, 1000) });
  scenario(test, 'a long list is drawn as you scroll, and search covers all of it', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    assert.equal((await p.handles()).length, 100);
    await t.until(async () => {
      await p.el('.body').evaluate((e) => { e.scrollTop = e.scrollHeight; });
      return (await p.handles()).length === 250;
    }, 'every row');
    await p.el('input[type=search]').fill('nb249');
    assert.deepEqual(await p.handles(), ['nb249']);
  });
}
{
  const S = instagram({ followers: [user('left', 1), user('stays', 2)] });
  scenario(test, 'the badge counts who left while the panel was closed, and clears when it opens', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    S.followers = S.followers.slice(1);
    await p.button('Check now').click();
    await p.button('Close').click();
    await t.until(async () => (await t.badge()) === '1', 'the badge');
    await p.show();
    await t.until(async () => (await t.badge()) === '', 'the badge to clear');
  });
}
{
  const S = instagram({ following: [user('friend', 1), user('stranger', 2)] });
  const now = Date.now();
  scenario(test, 'a backup restores into an empty profile, and never lowers the action count', S, () => ({ storage: checked(S, { 'fbc.white.9': { friend: 1 }, 'fbc.actions.9': { times: [now - 9000000], pausedUntil: 0, warned: true } }) }), async (t) => {
    const p = await t.open();
    await p.button('Settings').click();
    const [dl] = await Promise.all([p.page.waitForEvent('download'), p.button('Back up').click()]);
    assert.match(dl.suggestedFilename(), /^follow-check-backup-me-\d{4}-\d\d-\d\d\.json$/);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    await p.page.close();
    await t.set({ 'fbc.acct.9': null, 'fbc.hist.9': null, 'fbc.white.9': null, 'fbc.dates.9': null, 'fbc.actions.9': { times: [now - 8000000], pausedUntil: 0, warned: true } });
    const q = await t.open();
    await q.el('.empty').filter({ hasText: 'Restore it from Settings' }).waitFor();
    await q.button('Settings').click();
    const pick = (body) => q.el('input[type=file][accept=".json,application/json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(body) });
    await pick(text.replace('"uid":"9"', '"uid":"8"'));
    await q.toast('belongs to another Instagram account');
    await pick('{}');
    await q.toast('not a backup file');
    assert.equal(await t.get('fbc.white.9'), null, 'a refused file changes nothing');
    await pick(text);
    await q.confirm();
    await q.toast('Backup restored');
    assert.deepEqual(await q.handles(), ['stranger']);
    assert.deepEqual(await t.get('fbc.white.9'), { friend: 1 });
    assert.deepEqual((await t.get('fbc.actions.9')).times, [now - 9000000, now - 8000000]);
  });
}
{
  const S = instagram({ following: [user('stranger', 1)] });
  scenario(test, 'the panel switches to Arabic, right to left, and remembers it', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    await p.button('عربي').click();
    await p.button('افحص دلوقتي').waitFor();
    assert.equal(await p.el('.drawer').getAttribute('dir'), 'rtl');
    await p.page.close();
    const q = await t.open();
    await q.button('افحص دلوقتي').waitFor();
  });
}

{
  const S = instagram({ following: [user('stranger', 1)] });
  scenario(test, 'on a phone-sized screen every setting and the report can be reached', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    await p.page.setViewportSize({ width: 380, height: 640 });
    await p.button('Settings').click();
    const reach = async (b) => { await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); assert.ok(r && r.y >= 0 && r.y + r.height <= 640, await b.textContent()); };
    for (const name of ['Import export file', 'Restore', 'Test Instagram access']) await reach(p.button(name));
    await p.button('Problem report').click();
    for (const name of ['Copy report', 'Open a GitHub issue']) await reach(p.button(name));
  });
}

// The other hosts run the built bundle inside the page.
const bundle = '<script>' + fs.readFileSync(path.join(root, 'dist', 'checker.js'), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>';
const firstCheck = async (p) => {
  await p.button('Check now').click();
  await p.toast('Checked');
  assert.deepEqual(await p.handles(), ['stranger']);
};
{
  const S = instagram({ following: [user('stranger', 1)], pageScript: bundle });
  scenario(test, 'userscript: a check is kept in the site\'s storage across a reload', S, { host: 'page' }, async (t) => {
    const p = await t.open();
    await firstCheck(p);
    await p.page.reload();
    await p.show();
    assert.deepEqual(await p.handles(), ['stranger']);
  });
}
{
  // The parts of the app's bridge the panel needs; its files stand in as a second localStorage prefix.
  const bridge = `<script>window.FBC_HOST = 'android'; window.FollowCheckHost = {
    storeGet: (k) => localStorage.getItem('app:' + k) || '', storeSet: (k, v) => { localStorage.setItem('app:' + k, v); return true; }, storeRemove: (k) => localStorage.removeItem('app:' + k),
    saveText: (name, mime, text) => { window.saved = { name, mime, text }; return true; }, noteCheck: (at) => { window.noted = at; }, latestRelease: () => '', appVersion: () => '1.0.28', canPickFiles: () => true,
  };</script>`;
  const S = instagram({ following: [user('stranger', 1)], pageScript: bridge + bundle });
  scenario(test, 'app: a check goes to the app\'s files, and a backup through its bridge', S, { host: 'page' }, async (t) => {
    const p = await t.open();
    await firstCheck(p);
    const seen = await p.page.evaluate(() => ({ app: !!localStorage.getItem('app:fbc.acct.9'), site: localStorage.getItem('fbc:fbc.acct.9'), noted: window.noted > 0 }));
    assert.deepEqual(seen, { app: true, site: null, noted: true });
    await p.button('Settings').click();
    await p.button('Back up').click();
    await p.toast('Saved follow-check-backup-me');
    assert.equal(await p.page.evaluate(() => JSON.parse(window.saved.text).uid), '9');
  });
}
