'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { user, users, instagram, checked, scenario } = require('./harness.js');

const shot = (p, name) => (process.env.SHOTS ? p.page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' }) : null);

{
  const S = instagram({ following: [user('open', 1), user('locked', 2, { is_private: true }), user('kept', 3)], followers: [user('fan', 4)] });
  scenario(test, 'filters fold away, say how many are on, and clear together', S, () => ({ storage: checked(S, { 'fbc.white.9': { kept: 1 } }) }), async (t) => {
    const p = await t.open();
    const box = (name) => p.page.getByRole('checkbox', { name });
    assert.equal(await box('Show protected').isVisible(), false);
    await p.button('Filters').click();
    assert.equal(await p.button('Filters').getAttribute('aria-expanded'), 'true');
    await box('Show protected').check();
    await p.el('.filters select').last().selectOption('public');
    assert.deepEqual(await p.handles(), ['kept', 'open']);
    await shot(p, 'filters');
    await p.button('Filters (2)').click();
    assert.equal(await box('Show protected').isVisible(), false);
    assert.deepEqual(await p.handles(), ['kept', 'open'], 'folding keeps the filters');
    await p.el('[data-tab=fans]').click();
    await p.button('Filters (1)').waitFor(); // protected accounts only matter in the first list
    await p.el('[data-tab=changes]').click();
    assert.equal(await p.button(/^Filters/).isVisible(), false);
    await p.el('[data-tab=notback]').click();
    await p.button('Filters (2)').click();
    await p.button('Clear filters').click();
    await p.button('Filters').waitFor();
    assert.deepEqual(await p.handles(), ['locked', 'open']);
  });
}
{
  const S = instagram({ following: users('nb', 3, 100), followers: [user('fan', 4)] });
  scenario(test, 'More holds the rest, closes every way it should, and leads back', S, () => ({ storage: checked(S, { 'fbc.white.9': { nb001: 1 } }) }), async (t) => {
    const p = await t.open();
    const menu = p.el('.menu');
    await p.button('More').click();
    await shot(p, 'menu');
    assert.deepEqual(await menu.getByRole('button').allTextContents(), ['Protected (1)', 'Pending (0)', 'Actions (0)', 'Load counts', 'Copy usernames', 'Download CSV', 'Share card']);
    await p.page.keyboard.press('Escape');
    assert.equal(await menu.isVisible(), false);
    assert.equal(await p.el('.drawer').isVisible(), true, 'Escape closes the menu first');
    await p.button('More').click();
    await p.el('.ledger').click();
    assert.equal(await menu.isVisible(), false);
    assert.equal(await p.button('More').getAttribute('aria-expanded'), 'false');
    await p.el('[data-tab=fans]').click();
    await p.more('Protected (1)');
    assert.equal(await menu.isVisible(), false);
    await p.el('.prot .handle').filter({ hasText: '@nb001' }).waitFor();
    await p.button('Back to the list').click();
    assert.deepEqual(await p.handles(), ['fan'], 'back to the list it came from');
    await p.el('[data-tab=notback]').click();
    await p.button('More').click();
    const [dl] = await Promise.all([p.page.waitForEvent('download'), p.button('Download CSV').click()]);
    assert.match(fs.readFileSync(await dl.path(), 'utf8'), /nb000[\s\S]*nb002/);
    await p.page.keyboard.press('Escape');
    assert.equal(await p.el('.drawer').isVisible(), false);
  });
}
{
  const S = instagram({ following: users('nb', 6, 100) });
  scenario(test, 'loading counts shows its progress outside the menu and stops there', S, () => ({ storage: checked(S) }), async (t) => {
    const p = await t.open();
    await p.more('Load counts');
    await p.button('Counts 1/6, tap to stop').click();
    await p.toast(/^Stopped|Counts|counts/);
    await t.until(async () => !(await p.button(/tap to stop/).isVisible()), 'the progress to go');
    await p.button('More').click();
    assert.equal(await p.button('Load counts').isVisible(), true);
    const loaded = Object.keys(await t.get('fbc.counts')).length;
    assert.ok(loaded >= 1 && loaded < 6);
  });
}
for (const [lang, name] of [['en', 'More'], ['ar', 'المزيد']]) {
  const S = instagram({ following: users('nb', 9, 100) });
  scenario(test, 'on a phone the toolbar is short and the menu fits: ' + lang, S, () => ({ ui: { lang }, storage: checked(S) }), async (t) => {
    const p = await t.open();
    await p.page.setViewportSize({ width: 360, height: 740 });
    const bar = await p.el('.results > .toolbar').first().boundingBox();
    assert.ok(bar.height <= 90, 'at most two lines, not ' + bar.height);
    await p.button(name).click();
    const m = await p.el('.menu').boundingBox();
    await shot(p, 'phone-' + lang);
    assert.ok(m.x >= 0 && m.x + m.width <= 360, 'inside the screen');
    const last = p.el('.menu button').last();
    await last.scrollIntoViewIfNeeded();
    const b = await last.boundingBox();
    assert.ok(b.y >= 0 && b.y + b.height <= 740);
  });
}
