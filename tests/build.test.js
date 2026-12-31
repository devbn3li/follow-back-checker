'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { build, panelParts, joinPanel } = require('../scripts/build.js');

test('bundle carries every part and the version from the manifest', () => {
  const out = build();
  assert.match(out.version, /^\d+\.\d+\.\d+$/);
  assert.ok(out.bundle.includes('var FBC_CSS'), 'styles');
  assert.ok(out.bundle.includes('root.FBC_CORE = factory()'), 'core');
  assert.ok(out.bundle.includes('root.FBC_I18N = factory()'), 'i18n');
  assert.ok(out.bundle.includes('window.__fbcLoaded = true'), 'content');
  assert.ok(out.userscript.startsWith('// ==UserScript=='));
  assert.ok(out.userscript.includes('// @match        https://www.instagram.com/*'));
  assert.ok(out.userscript.includes(`// @version      ${out.version}`));
  assert.ok(out.bookmarklet.startsWith('javascript:'));
  assert.ok(decodeURIComponent(out.bookmarklet.slice('javascript:'.length)).startsWith('window.FBC_HOST="bookmarklet";'));
});

test('bundle parses and exposes core and i18n without a DOM', () => {
  const out = build();
  const sandbox = { self: {}, console };
  sandbox.self.self = sandbox.self;
  // The content script returns early without window.top, so only the globals are checked here.
  sandbox.window = { top: {} };
  vm.runInNewContext(out.bundle, sandbox, { filename: 'checker.js' });
  assert.equal(typeof sandbox.self.FBC_CORE.derive, 'function');
  assert.equal(typeof sandbox.self.FBC_I18N.ar.fab, 'string');
});

test('the export reader carries the current core.js and needs nothing from the network to read a zip', () => {
  const { withCore } = require('../scripts/build.js');
  const out = build();
  const core = fs.readFileSync(path.join(__dirname, '..', 'extension', 'core.js'), 'utf8');
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8'), out.web, 'web/index.html is stale: npm run build');
  assert.ok(out.web.includes(core.trimEnd()));
  assert.ok(!/<script[^>]+src=/i.test(out.web), 'no external scripts');
  assert.equal(withCore(out.web, core), out.web, 'building again changes nothing');
  assert.throws(() => withCore('<html></html>', core), /markers/);
});

test('content.js is the join of src/panel, in the order of the numbers', () => {
  const parts = panelParts();
  const out = build();
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'extension', 'content.js'), 'utf8'), out.content, 'extension/content.js is stale or edited by hand: change src/panel/ and run npm run build');
  assert.deepEqual(parts.map((p) => Number(p.name.slice(0, 2))), parts.map((p, i) => i + 1), 'numbered from 01 without gaps or repeats');
  let at = 0;
  for (const p of parts) {
    const found = out.content.indexOf(p.code.trimEnd(), at);
    assert.ok(found >= at, p.name + ' is in the file, after the part before it');
    at = found + p.code.trimEnd().length;
  }
  assert.ok(out.bundle.endsWith(out.content), 'the other hosts get the same panel');
  assert.throws(() => joinPanel([{ name: 'notes.txt', code: '' }]), /notes\.txt/);
});

test('every part stands on its own: it parses, says what it is and stays short', () => {
  for (const { name, code } of panelParts()) {
    assert.doesNotThrow(() => new vm.Script('(() => {' + code + '\n})', { filename: name }), name);
    assert.match(code, /^\/\/ --- \S/, name + ' starts with a line saying what it holds');
    assert.ok(code.split('\n').length <= 350, name + ' is over 350 lines: split it');
  }
});

test('no two parts declare the same function', () => {
  // A repeated const or class stops the whole file from parsing; a repeated function silently replaces the first.
  const seen = new Map();
  for (const { name, code } of panelParts()) {
    for (const [, fn] of code.matchAll(/^(?:async )?function (\w+)/gm)) {
      assert.ok(!seen.has(fn), `${fn} is in ${seen.get(fn)} and in ${name}`);
      seen.set(fn, name);
    }
  }
  assert.ok(seen.size > 100, 'the declarations were found');
});
