// --- the tabs and their numbers, the marks (done, protected), downloads and copying
function applySnapshot() {
  const snap = state.snap;
  if (!snap) {
    ui.me.textContent = '';
    ui.status.textContent = state.uid ? t('statusNotChecked') : t('statusLogin');
    ui.results.hidden = true;
    ui.empty.hidden = false;
    ui.empty.textContent = state.uid ? t('emptyClick') + ' ' + t('emptyRestore') : t('emptyLogin');
    return;
  }
  ui.me.textContent = snap.me ? '@' + snap.me : '';
  ui.status.textContent = t('lastCheck', { when: fmtDT(snap.at) });
  const following = new Map(snap.following.map((r) => [r.u, r]));
  const followers = new Map(snap.followers.map((r) => [r.u, r]));
  state.lists = derive(following, followers);
  refreshFlags();
  ui.results.hidden = false;
  const nf = following.size, nw = followers.size;
  ui.ledger.textContent = t('ledger', { nf: num(nf), nfRaw: nf, nw: num(nw), nwRaw: nw });
  const partial = snap.partial && typeof snap.partial === 'object' ? snap.partial : null;
  const notes = [];
  if (partial && partial.following) notes.push(t('partialWarn', { got: num(partial.following.got), total: num(partial.following.total), what: t('partialFollowing') }));
  if (partial && partial.followers) notes.push(t('partialWarn', { got: num(partial.followers.got), total: num(partial.followers.total), what: t('partialFollowers') }));
  if (snap.unsure) notes.push(t('unsureNote', { n: num(snap.unsure) }));
  ui.notice.textContent = notes.join(' ');
  ui.notice.hidden = notes.length === 0;
  applyTiles();
  renderList();
}
function applyTiles() {
  const L = state.lists;
  if (!L || !state.snap) return;
  updateResume();
  const nf = state.snap.following.length, nw = state.snap.followers.length;
  const protectedN = L.notback.filter((r) => isProtected(r.u)).length;
  const shown = L.notback.length - protectedN;
  const leftN = whoLeft(L.notback.filter((r) => !isProtected(r.u)), state.left).length;
  const loopN = L.notback.filter((r) => !isProtected(r.u) && state.loops.has(r.u)).length;
  setTile('notback', num(shown), t('subOfFollowing', { pct: pct(shown, nf) })
    + (leftN ? ' · ' + t('nLeft', { n: num(leftN) }) : '')
    + (loopN ? ' · ' + t('nLoop', { n: num(loopN) }) : '')
    + (protectedN ? ' · ' + t('nProtected', { n: num(protectedN) }) : ''));
  const fansLeft = L.fans.filter((r) => state.left.has(r.u)).length;
  setTile('fans', num(L.fans.length), t('subOfFollowers', { pct: pct(L.fans.length, nw) }) + (fansLeft ? ' · ' + t('nLeftBefore', { n: num(fansLeft) }) : ''));
  setTile('mutual', num(L.mutual.length), t('subOfFollowing', { pct: pct(L.mutual.length, nf) }));
  const pts = state.hist && Array.isArray(state.hist.points) ? state.hist.points : [];
  const lastAt = pts.length ? pts[pts.length - 1].at : 0;
  const g = groupEvents(state.hist && Array.isArray(state.hist.events) ? state.hist.events : []).find((x) => x.at === lastAt);
  if (pts.length >= 2) setTile('changes', `+${num(g ? g.gained : 0)} / −${num(g ? g.lost : 0)}`, t('subHistory'), true);
  else setTile('changes', '—', t('subHistoryNone'));
}
function visible(rows) {
  const q = state.q.trim().toLowerCase().replace(/^@/, '');
  if (!q) return rows;
  return rows.filter((r) => r.u.includes(q) || (r.from && r.from.includes(q)) || (r.name && r.name.toLowerCase().includes(q)));
}
const doneKey = (u) => state.tab + ':' + u;
const isDone = (u) => !!state.done[doneKey(u)];
function setDone(u, v) {
  if (v) state.done[doneKey(u)] = 1; else delete state.done[doneKey(u)];
  if (state.uid) storageSet({ [doneStoreKey(state.uid)]: state.done });
}
// Protected accounts: followed on purpose, kept out of "don't follow you back".
const isProtected = (u) => !!state.white[u];
function saveWhite() {
  if (state.uid) storageSet({ [whiteStoreKey(state.uid)]: state.white });
  updateProtectedBtn();
}
function setProtected(u, v) {
  if (v) state.white[u] = 1; else delete state.white[u];
  saveWhite();
}
function addProtected(names) {
  let added = 0;
  for (const u of names) if (!state.white[u]) { state.white[u] = 1; added++; }
  saveWhite();
  toast(added ? t('toastAdded', { n: num(added) }) : t('toastNothingToAdd'));
  applyTiles();
  renderList();
}
function addProtectedFromText() {
  const names = parseUsernames(ui.protText.value);
  if (!names.length) { toast(t('toastNothingToAdd')); return; }
  ui.protText.value = '';
  addProtected(names);
}
function importProtectedFile() {
  const f = ui.protFile.files && ui.protFile.files[0];
  ui.protFile.value = '';
  if (!f) return;
  f.text().then((text) => addProtected(parseUsernames(text)), () => toast(t('toastNothingToAdd')));
}
function exportProtected() {
  const names = Object.keys(state.white).sort();
  if (!names.length) { toast(t('toastNothing')); return; }
  downloadText('follow-check-protected.json', 'application/json', JSON.stringify({ protected: names }, null, 2));
}
function lookupRecord(u) {
  const s = state.snap;
  if (!s) return null;
  return s.following.find((r) => r.u === u) || s.followers.find((r) => r.u === u) || null;
}
// Saves a text file: through the Android app when it hosts the page, otherwise as a browser download.
function downloadText(name, mime, text) {
  try {
    const bridge = window.FollowCheckHost;
    if (bridge && typeof bridge.saveText === 'function') {
      const ok = bridge.saveText(name, mime, text);
      toast(ok ? t('toastSaved', { name }) : t('toastSaveFailed'));
      return;
    }
    if (HOST === 'android') { toast(t('needUpdate')); return; }
  } catch (e) { /* fall through to the browser download */ }
  try {
    const blob = new Blob([text], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    root.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(t('toastSaved', { name }));
  } catch (e) {
    toast(t('toastSaveFailed'));
  }
}
function downloadCurrent() {
  if (!state.lists) return;
  const profile = (u) => 'https://www.instagram.com/' + u + '/';
  if (state.tab === 'protected') { exportProtected(); return; }
  let rows, name;
  if (state.tab === 'pending') {
    const list = visible(state.pending);
    if (!list.length) { toast(t('toastNothing')); return; }
    rows = [['username', 'name', 'pending_since', 'profile']].concat(list.map((r) => [r.u, r.name || '', new Date(r.ts).toISOString(), profile(r.u)]));
    name = 'follow-check-pending.csv';
  } else if (state.tab === 'actions') {
    const list = visible(state.log);
    if (!list.length) { toast(t('toastNothing')); return; }
    rows = [['date', 'action', 'username', 'name', 'undone', 'profile']].concat(list.map((e) => [new Date(e.at).toISOString(), e.type, e.u, e.name || '', e.undone ? new Date(e.undone).toISOString() : '', profile(e.u)]));
    name = 'follow-check-actions.csv';
  } else if (state.tab === 'changes') {
    const evs = filteredEvents();
    if (!evs.length) { toast(t('toastNothing')); return; }
    rows = [['date', 'event', 'username', 'name', 'profile', 'previous_username']].concat(evs.map((e) => [new Date(e.at).toISOString(), e.type, e.u, e.name || '', profile(e.u), e.from || '']));
    name = 'follow-check-history.csv';
  } else {
    const list = listRows();
    if (!list.length) { toast(t('toastNothing')); return; }
    const yes = (v) => (v ? 'yes' : 'no');
    rows = [['username', 'name', 'private', 'verified', 'protected', 'handled', 'profile']]
      .concat(list.map((r) => [r.u, r.name || '', yes(r.priv), yes(r.ver), yes(isProtected(r.u)), yes(isDone(r.u)), profile(r.u)]));
    name = 'follow-check-' + state.tab + '.csv';
  }
  downloadText(name, 'text/csv', '﻿' + toCsv(rows));
}
function currentUsernames() {
  if (!state.lists) return [];
  if (state.tab === 'changes') return [...new Set(filteredEvents().map((e) => e.u))];
  if (state.tab === 'protected') return Object.keys(state.white).sort();
  if (state.tab === 'pending') return visible(state.pending).map((r) => r.u);
  if (state.tab === 'actions') return [...new Set(visible(state.log).map((e) => e.u))];
  return listRows().map((r) => r.u);
}
function copyList() {
  const names = currentUsernames();
  if (!names.length) { toast(t('toastNothing')); return; }
  copyText(names.join('\n'), t('toastCopied', { n: num(names.length), nRaw: names.length }));
}
function copyText(text, said) {
  const ok = () => toast(said);
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch (e) { done = false; }
    ta.remove();
    if (done) ok(); else toast(t('toastCopyBlocked'));
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback);
  else fallback();
}
