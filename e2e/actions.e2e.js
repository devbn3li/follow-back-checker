'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { user, users, instagram, checked, scenario } = require('./harness.js');

const DESTROY = (id) => '/api/v1/friendships/destroy/' + id + '/';
const paths = (S) => S.posts.map((x) => x.path);

{
  const S = instagram({ following: [user('stranger', 1), user('other', 2)] });
  scenario(test, 'unfollow: two taps, a warning the first time, a check right before, and the lists follow', S, () => ({ storage: checked(S, { 'fbc.actions.9': null }) }), async (t) => {
    const p = await t.open();
    await p.row('stranger').getByRole('button', { name: 'Unfollow', exact: true }).click();
    await p.page.waitForTimeout(300);
    assert.deepEqual(S.log, [], 'one tap sends nothing');
    await p.row('stranger').getByRole('button', { name: 'Sure? Tap again' }).click();
    await p.button('I understand').click();
    await p.toast('Unfollowed @stranger');
    assert.deepEqual(S.log.slice(0, 2), ['GET /api/v1/friendships/show/1/', 'POST ' + DESTROY(1)]);
    assert.deepEqual(await p.handles(), ['other']);
    assert.equal((await t.get('fbc.actions.9')).times.length, 1);
    assert.deepEqual((await t.get('fbc.log.9')).map((e) => e.type + ' ' + e.u), ['unfollow stranger']);
    await p.tapTwice('other', 'Unfollow');
    await p.toast('Wait');
    assert.deepEqual(paths(S), [DESTROY(1)], 'the gap between actions holds');
  });
}
{
  const S = instagram({ following: [user('stranger', 1)] });
  scenario(test, 'nothing is sent when the account follows you by now', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    S.followers = [user('stranger', 1)];
    await p.tapTwice('stranger', 'Unfollow');
    await p.toast('@stranger follows you now');
    assert.deepEqual(S.posts, []);
    assert.deepEqual(await p.handles(), []);
  });
}
{
  const S = instagram({ following: [user('stranger', 1), user('other', 2)], restUnfollow: 'blocked' });
  scenario(test, 'a block from Instagram pauses every action', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    await p.tapTwice('stranger', 'Unfollow');
    await p.toast('Instagram is refusing actions');
    const pause = (await t.get('fbc.actions.9')).pausedUntil - Date.now();
    assert.ok(pause > 115 * 60000 && pause <= 120 * 60000, 'two hours');
    const sent = S.log.length;
    await p.tapTwice('other', 'Unfollow');
    await p.page.waitForTimeout(300);
    assert.equal(S.log.length, sent, 'nothing more is sent');
    assert.deepEqual(await p.handles(), ['other', 'stranger']);
  });
}
{
  const S = instagram({ following: [user('stranger', 1)], restUnfollow: 'missing' });
  scenario(test, 'when the old unfollow route is gone, the site\'s own mutation is used', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    await p.tapTwice('stranger', 'Unfollow');
    await p.toast('Unfollowed @stranger');
    assert.deepEqual(paths(S), [DESTROY(1), '/api/graphql']);
    const form = new URLSearchParams(S.posts[1].body);
    assert.equal(form.get('fb_dtsg'), 'dtsg-token');
    assert.equal(form.get('lsd'), 'lsd-token');
    assert.match(form.get('doc_id'), /^\d+$/);
  });
}
{
  const S = instagram({ followers: [user('locked', 1, { is_private: true })], privateIds: ['1'] });
  scenario(test, 'following back a private account becomes a pending request', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    await p.el('[data-tab=fans]').click();
    await p.tapTwice('locked', 'Follow back');
    await p.toast('Follow request sent to @locked');
    assert.deepEqual(paths(S), ['/api/v1/friendships/create/1/']);
    await p.more('Pending (1)');
    assert.deepEqual(await p.handles(), ['locked']);
  });
}
{
  const S = instagram({ following: users('nb', 30, 100) });
  scenario(test, 'picked accounts: the ticks survive a search, protected ones cannot be picked, only those are unfollowed', S, () => ({ storage: checked(S, { 'fbc.white.9': { nb005: 1 } }) }), async (t) => {
    const p = await t.open();
    await p.button('Select accounts').click();
    const search = p.el('input[type=search]');
    for (const u of ['nb003', 'nb020']) {
      await search.fill(u);
      await p.page.getByRole('checkbox', { name: 'Select @' + u }).check();
    }
    await p.button('Filters').click();
    await p.page.getByRole('checkbox', { name: 'Show protected' }).check();
    await search.fill('nb005');
    assert.equal(await p.page.getByRole('checkbox', { name: 'Select @nb005' }).isDisabled(), true);
    await search.fill('');
    await p.button('Unfollow selected (2)').click();
    assert.match(await p.el('.mtext').textContent(), /The 2 accounts you selected/);
    assert.deepEqual(S.log, [], 'nothing before the confirmation');
    await p.confirm();
    await p.el('.hint[role=status]').filter({ hasText: 'Done: unfollowed 2 of 2' }).waitFor();
    assert.deepEqual(paths(S), [DESTROY(103), DESTROY(120)]);
    assert.equal(await t.get('fbc.batch.9'), null);
    const [a, b] = (await t.get('fbc.actions.9')).times;
    assert.ok(b - a >= 3000, 'the gap of the chosen speed');
  });
}
