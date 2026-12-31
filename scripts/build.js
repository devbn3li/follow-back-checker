// Joins src/panel/ into extension/content.js, then builds the single-file bundle used by the Android app,
// the userscript and the bookmarklet from the extension sources. Run: npm run build
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const REPO = 'https://github.com/devbn3li/follow-back-checker';
const RAW = 'https://raw.githubusercontent.com/devbn3li/follow-back-checker/main/dist';

// The panel is one function whose parts share their variables, so the parts are joined as they are, in the
// order of their numbers. A constant has to come before code that uses it while loading; functions can be anywhere.
const PANEL = 'src/panel';
const panelParts = () => fs.readdirSync(path.join(root, PANEL)).sort().map((name) => ({ name, code: read(PANEL + '/' + name) }));
const PANEL_HEAD = `// Built from ${PANEL}/ by scripts/build.js; do not edit by hand.
//
// Follow Back Checker: runs on instagram.com inside your own logged-in session.
// It calls the same endpoints the website uses when you scroll a followers list,
// paces the requests, compares the two lists, and keeps a per-account history locally.
// Nothing leaves the browser. Pure logic lives in core.js, strings in i18n.js, CSS in styles.js.
// Hosts: Chrome extension (default), the Android app (window.FBC_HOST = 'android'),
// a userscript, or a bookmarklet (window.FBC_HOST = 'bookmarklet').
`;
function joinPanel(parts) {
  for (const p of parts) if (!/^\d\d-[a-z]+\.js$/.test(p.name)) throw new Error(`${PANEL}/${p.name}: expected a name like 05-build.js`);
  const body = parts.map((p) => `// ===== ${PANEL}/${p.name}\n${p.code.trimEnd()}\n`).join('\n');
  return `${PANEL_HEAD}(() => {\n'use strict';\n\n${body}})();\n`;
}

function build() {
  const manifest = JSON.parse(read('extension/manifest.json'));
  const version = manifest.version;
  const content = joinPanel(panelParts());
  const parts = [...['styles.js', 'core.js', 'i18n.js'].map((f) => read('extension/' + f)), content];
  const banner = `/* Follow Back Checker ${version}. Built from extension/ by scripts/build.js; do not edit by hand. ${REPO} */\n`;
  const bundle = banner + `if (typeof window !== 'undefined') window.FBC_VERSION = '${version}';\n` + parts.join('\n;\n');
  const userscript = [
    '// ==UserScript==',
    '// @name         Follow Back Checker',
    `// @namespace    ${REPO}`,
    `// @version      ${version}`,
    '// @description  Who you follow that does not follow you back, from your own logged-in instagram.com session. Nothing leaves the browser.',
    '// @author       devbn3li',
    '// @match        https://www.instagram.com/*',
    '// @grant        none',
    '// @run-at       document-idle',
    `// @updateURL    ${RAW}/follow-back-checker.user.js`,
    `// @downloadURL  ${RAW}/follow-back-checker.user.js`,
    '// ==/UserScript==',
    '',
    bundle,
  ].join('\n');
  const bookmarklet = 'javascript:' + encodeURIComponent('window.FBC_HOST="bookmarklet";' + bundle);
  return { version, content, bundle, userscript, bookmarklet, web: withCore(read('web/index.html'), read('extension/core.js')) };
}

// The export reader is one file that works offline, so core.js is copied into it between its markers.
const CORE_BLOCK = /\/\* core:begin[^*]*\*\/[\s\S]*?\/\* core:end \*\//;
function withCore(html, core) {
  if (!CORE_BLOCK.test(html)) throw new Error('web/index.html has no core:begin / core:end markers');
  const block = '/* core:begin. Copied from extension/core.js by scripts/build.js; edit it there. */\n' + core.trimEnd() + '\n/* core:end */';
  return html.replace(CORE_BLOCK, () => block);
}

function write(rel, text) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  return p;
}

if (require.main === module) {
  const out = build();
  const written = [
    write('extension/content.js', out.content),
    write('dist/checker.js', out.bundle),
    write('dist/follow-back-checker.user.js', out.userscript),
    write('dist/bookmarklet.txt', out.bookmarklet),
    write('android/app/src/main/assets/checker.js', out.bundle),
    write('web/index.html', out.web),
  ];
  for (const p of written) console.log('wrote', path.relative(root, p), fs.statSync(p).size, 'bytes');
}

module.exports = { build, withCore, panelParts, joinPanel };
