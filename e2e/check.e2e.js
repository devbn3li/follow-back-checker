'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { user, instagram, checked, scenario } = require('./harness.js');

const check = async (t, p) => {
  const n = ((await t.get('fbc.hist.9')) || { points: [] }).points.length;
  await p.button('Check now').click();
  await t.until(async () => ((await t.get('fbc.hist.9')) || { points: [] }).points.length > n, 'the check to be saved');
  await p.toast('Checked');
};

{
  const S = instagram({ following: [user('stranger', 1), user('mutual', 2)], followers: [user('mutual', 2), user('fan', 3)] });
  scenario(test, 'a first check fills the lists and records no events', S, {}, async (t) => {
    const p = await t.open();
    await check(t, p);
    assert.deepEqual(await p.handles(), ['stranger']);
    await p.el('[data-tab=fans]').click();
    assert.deepEqual(await p.handles(), ['fan']);
    await p.el('[data-tab=mutual]').click();
    assert.deepEqual(await p.handles(), ['mutual']);
    assert.deepEqual((await t.get('fbc.hist.9')).events, []);
    assert.deepEqual(S.posts, [], 'a check only reads');
  });
}
{
  const S = instagram({
    following: [user('friend', 1), user('away', 2)],
    followers: [user('away', 2), user('skipped', 3), user('left', 4), user('silent', 5)],
  });
  scenario(test, 'a rename, an unfollow, a deactivation and skipped accounts are told apart', S, () => ({ storage: checked(S, { 'fbc.white.9': { friend: 1 } }) }), async (t) => {
    const p = await t.open();
    S.following[0].username = 'friend.new';
    S.followers = S.followers.filter((r) => r.username !== 'left');
    S.hidden = ['3', '5'];
    S.noAnswer = ['5'];
    S.deactivated = ['2'];
    await check(t, p);
    const events = (await t.get('fbc.hist.9')).events.map((e) => e.type + ' ' + e.u).sort();
    assert.deepEqual(events, ['deactivated away', 'lost left', 'renamed friend.new']);
    assert.deepEqual(await t.get('fbc.white.9'), { 'friend.new': 1 }, 'protection follows the new username');
    const last = (await t.get('fbc.acct.9')).last;
    assert.deepEqual(last.followers.map((r) => r.u + (r.unsure ? '?' : '')).sort(), ['silent?', 'skipped']);
    assert.match(await p.el('.notice').textContent(), /1 missing from this check could not be confirmed/);
    await p.el('[data-tab=changes]').click();
    await p.row('friend.new').getByText('was @friend').waitFor();
  });
}
{
  const S = instagram({ following: [user('stranger', 1)], followers: [], refuse: 401 });
  scenario(test, 'a refused session says so and keeps the saved lists', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    const before = await t.get('fbc.acct.9');
    await p.button('Check now').click();
    await p.el('.error').filter({ hasText: 'HTTP 401' }).waitFor();
    assert.deepEqual(await t.get('fbc.acct.9'), before);
    assert.deepEqual(await p.handles(), ['stranger']);
  });
}
{
  const S = instagram();
  scenario(test, 'logged out, the panel asks for a login and sends nothing', S, { loggedIn: false }, async (t) => {
    const p = await t.open();
    await p.el('.empty').filter({ hasText: 'Log in to Instagram in this tab' }).waitFor();
    assert.deepEqual(S.log, []);
  });
}
