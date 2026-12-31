'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '..', 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));

test('every icon in the manifest is a PNG of its size', () => {
  assert.deepEqual(manifest.action.default_icon, manifest.icons);
  for (const [size, file] of Object.entries(manifest.icons)) {
    const png = fs.readFileSync(path.join(dir, file));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', file);
    assert.equal(png.readUInt32BE(16), Number(size), file + ' width');
    assert.equal(png.readUInt32BE(20), Number(size), file + ' height');
  }
});

test('the badge follows the stored number and is drawn again at startup', () => {
  const on = {}, texts = [];
  let stored = 3;
  const event = (name) => ({ addListener: (f) => { on[name] = f; } });
  const chrome = {
    runtime: { onMessage: event('message'), onStartup: event('startup'), onInstalled: event('installed') },
    action: { onClicked: event('clicked'), setBadgeText: ({ text }) => texts.push(text), setBadgeBackgroundColor() {} },
    storage: { onChanged: event('changed'), local: { get: (keys, cb) => cb({ 'fbc.badge': stored }) } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), { chrome });
  on.startup();
  on.changed({ 'fbc.badge': { newValue: 120 } }, 'local');
  on.changed({ 'fbc.badge': { newValue: 0 } }, 'local');
  on.changed({ 'fbc.ui': { newValue: {} } }, 'local');
  stored = undefined;
  on.installed();
  assert.deepEqual(texts, ['3', '99+', '', '']);
});

test('the manifest key pins the extension id', () => {
  // Chrome: the first 128 bits of the key's SHA-256, written with the letters a to p. Another id means empty storage.
  const hash = require('node:crypto').createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex');
  assert.equal([...hash.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(''), 'alchckihegmkjpdknpnenpncgdhmajdg');
});
