'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { user, users, instagram, checked, scenario } = require('./harness.js');

{
  const S = instagram({ following: users('nb', 10, 100) });
  scenario(test, 'one tab works, the other waits, and picks the run up only when asked', S, () => ({ storage: checked(S) }), async (t) => {
    const a = await t.open(), b = await t.open();
    await a.page.bringToFront();
    await a.button('Unfollow automatically').click();
    await a.confirm();
    await t.until(() => S.posts.length === 1, 'the first unfollow');
    await b.page.bringToFront();
    await b.el('.resume').filter({ hasText: 'Another Instagram tab is working' }).waitFor();
    await t.until(async () => !(await b.handles()).includes('nb000'), 'the other tab to see the change');
    await b.button('Check now').click();
    await b.toast('Another Instagram tab');
    await b.row('nb009').getByRole('button', { name: 'Protect', exact: true }).click();
    await a.page.close();
    const sent = S.posts.length;
    await b.button('Continue').waitFor();
    await b.page.waitForTimeout(500);
    assert.equal(S.posts.length, sent, 'it never continues by itself');
    const left = (await t.get('fbc.batch.9')).us;
    assert.ok(left.length >= 8 && left.length <= 10);
    await b.button('Continue').click();
    await b.confirm();
    await t.until(() => S.posts.length > sent, 'the run to continue');
    await b.button(/^Stop/).click();
    await b.button('Discard').click();
    await t.until(async () => !(await t.get('fbc.batch.9')), 'the rest to be discarded');
    assert.deepEqual(await t.get('fbc.white.9'), { nb009: 1 }, 'a tick in one tab survives work in the other');
    assert.equal(new Set(S.posts.map((x) => x.path)).size, S.posts.length, 'no account is unfollowed twice');
  });
}
{
  const S = instagram({ following: users('nb', 5, 100) });
  const times = Array.from({ length: 199 }, (_, i) => Date.now() - 7200000 - i * 1000); // the fast speed allows 200 a day
  scenario(test, 'the daily limit stops a run and keeps the rest', S, () => ({ storage: checked(S, { 'fbc.actions.9': { times, pausedUntil: 0, warned: true } }) }), async (t) => {
    const p = await t.open();
    await p.button('Unfollow automatically').click();
    await p.confirm();
    await p.el('.hint[role=status]').filter({ hasText: 'limit is reached after 1 of 5' }).waitFor();
    assert.equal(S.posts.length, 1);
    assert.equal((await t.get('fbc.batch.9')).us.length, 4);
    await p.button('Continue').click();
    await p.toast('limit');
    assert.equal(S.posts.length, 1);
  });
}
{
  const S = instagram({ following: [user('a', 1)] });
  scenario(test, 'a change saved in one tab shows in the other', S, () => ({ storage: checked(S) }), async (t) => {
    const a = await t.open(), b = await t.open();
    await a.page.bringToFront();
    await a.row('a').getByRole('button', { name: 'Protect', exact: true }).click();
    await b.page.bringToFront();
    await t.until(async () => !(await b.handles()).length, 'the row to go');
    await b.more('Protected (1)');
    await b.el('.prot .handle').filter({ hasText: '@a' }).waitFor();
  });
}
