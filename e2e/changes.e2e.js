'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { user, users, instagram, checked, scenario } = require('./harness.js');

{
  const S = instagram({ following: [user('stranger', 1), user('mutual', 2)], followers: [user('mutual', 2)] });
  scenario(test, 'a list in a new shape stops the check, keeps the data, and is named until it works again', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    const before = [await t.get('fbc.acct.9'), await t.get('fbc.hist.9')];
    S.change = (m, path) => (path.endsWith('/following/') ? { data: { accounts: S.following, status: 'ok', stranger: 1 } } : null);
    await p.button('Check now').click();
    await p.el('.error').filter({ hasText: 'does not understand' }).waitFor();
    await p.el('.health').filter({ hasText: 'Not working right now: the following list.' }).waitFor();
    assert.deepEqual([await t.get('fbc.acct.9'), await t.get('fbc.hist.9')], before);
    assert.equal(await t.updateLookups(), 1, 'it looks for a fix once');
    await p.el('.health').getByRole('button', { name: 'Problem report' }).click();
    const report = await p.el('.report textarea').inputValue();
    assert.match(report, /- following: shape, since \d{4}-\d\d-\d\d/);
    assert.match(report, /following\/following HTTP 200 shape \[status,\+2 other\]/);
    for (const secret of ['stranger', 'mutual', 'dtsg', 'csrf']) assert.ok(!report.includes(secret), secret);
    await p.el('.health').getByRole('button', { name: 'Hide' }).click();
    await p.el('.health').waitFor({ state: 'hidden' });
    S.change = null;
    await p.button('Check now').click();
    await p.toast('Checked');
    assert.deepEqual((await t.get('fbc.health')).parts, {});
    assert.equal(await t.updateLookups(), 1);
  });
}
{
  const S = instagram({ following: users('nb', 6, 100) });
  scenario(test, 'an empty list where Instagram counts several is not believed', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    S.hidden = S.following.map((r) => r.pk);
    await p.button('Check now').click();
    await p.el('.health').filter({ hasText: 'the following list' }).waitFor();
    assert.equal((await p.handles()).length, 6);
    assert.deepEqual((await t.get('fbc.hist.9')).events, []);
  });
}
{
  const S = instagram({ following: [user('stranger', 1)], followers: [user('fan', 2), user('skipped', 3)] });
  scenario(test, 'when the request about one account is gone, nobody is declared gone', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    S.hidden = ['3'];
    S.change = (m, path) => (path.includes('/friendships/show/') ? { status: 404 } : null);
    await p.button('Check now').click();
    await p.toast('Checked');
    await p.el('.health').filter({ hasText: 'checking one account' }).waitFor();
    assert.deepEqual((await t.get('fbc.hist.9')).events, []);
    assert.deepEqual((await t.get('fbc.acct.9')).last.followers.map((r) => r.u + (r.unsure ? '?' : '')), ['fan', 'skipped?']);
  });
}
{
  const S = instagram({ following: [user('stranger', 1), user('other', 2)] });
  scenario(test, 'an unfollow that every route turns down is named the second time', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    S.change = (m, path) => (m === 'POST' ? { status: 404 } : null);
    await p.tapTwice('stranger', 'Unfollow');
    await p.toast('HTTP 404');
    assert.equal(await p.el('.health').isVisible(), false, 'one failure proves nothing');
    await p.tapTwice('other', 'Unfollow');
    await p.el('.health').filter({ hasText: 'Not working right now: unfollowing.' }).waitFor();
    assert.deepEqual(await p.handles(), ['other', 'stranger']);
  });
}
{
  const S = instagram({ following: [user('stranger', 1)], refuse: 500 });
  scenario(test, 'a server error is not a change, and the test in Settings tells the two apart', S, () => ({ storage: checked(S, { 'fbc.health': { version: '0.0.1', hide: '', parts: { unfollow: { n: 9, since: 1, code: 'missing' } }, recent: [] } }) }), async (t) => {
    const p = await t.open();
    assert.equal(await p.el('.health').isVisible(), false, 'a new version starts clean');
    await p.button('Check now').click();
    await p.el('.error').filter({ hasText: 'HTTP 500' }).waitFor();
    assert.equal(await p.el('.health').isVisible(), false);
    S.refuse = 0;
    await p.button('Settings').click();
    await p.button('Test Instagram access').click();
    await p.el('.hint[role=status]').filter({ hasText: 'All good' }).waitFor();
    S.change = (m, path) => (path.endsWith('/followers/') ? { status: 404 } : null);
    await p.button('Test Instagram access').click();
    await p.el('.hint[role=status]').filter({ hasText: 'Not answering as expected: the followers list.' }).waitFor();
    await p.el('.health').filter({ hasText: 'the followers list' }).waitFor();
    assert.deepEqual(S.posts, [], 'the test only reads');
    if (process.env.SHOT) await p.page.screenshot({ path: process.env.SHOT });
  });
}
