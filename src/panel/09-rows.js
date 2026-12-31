// --- one account row and its picture, and drawing the open list

// Avatars load when their row comes into view: the panel scrolls inside its own box, so the browser's
// own lazy loading is not relied on. A link that fails is tried on the other picture host (see
// picCandidates) before the first letter stands in, and the failures are counted for the Settings box,
// since a phone cannot show its console.
const pics = { failed: 0, host: '' };
const avatarWatch = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    avatarWatch.unobserve(en.target);
    if (en.target.dataset.src) { en.target.src = en.target.dataset.src; delete en.target.dataset.src; }
  }
}, { rootMargin: '400px' }) : null;
function avatarNode(r) {
  if (!r.pic) return h('span', { class: 'avatar ph' }, (r.u || '?').charAt(0).toUpperCase());
  const img = h('img', { class: 'avatar', alt: '', onclick: () => openLightbox(r) });
  const tries = picCandidates(r.pic);
  let i = 0;
  img.addEventListener('error', () => {
    if (++i < tries.length) { img.src = tries[i]; return; }
    pics.failed++;
    if (!pics.host) { try { pics.host = new URL(r.pic).host; } catch (e) { pics.host = '?'; } }
    img.replaceWith(h('span', { class: 'avatar ph' }, (r.u || '?').charAt(0).toUpperCase()));
    if (pics.failed === 1 || pics.failed % 25 === 0) updatePicStatus();
  });
  if (avatarWatch) { img.dataset.src = tries[0]; avatarWatch.observe(img); } else img.src = tries[0];
  return img;
}
function updatePicStatus() {
  ui.picStatus.hidden = !pics.failed;
  if (pics.failed) ui.picStatus.textContent = t('picFail', { n: num(pics.failed), host: pics.host });
}
function rowNode(r, withCheck) {
  const row = h('div', { class: 'row' + (withCheck && isDone(r.u) ? ' done' : '') });
  const picking = withCheck && state.selecting && state.tab === 'notback';
  if (picking) {
    const cb = h('input', { type: 'checkbox', checked: state.picked.has(r.u), disabled: !r.id || isProtected(r.u), 'aria-label': t('pickOne', { u: r.u }) });
    cb.addEventListener('change', () => { if (cb.checked) state.picked.add(r.u); else state.picked.delete(r.u); labelBatch(); });
    row.append(h('label', { class: 'chk' }, cb));
  } else if (withCheck) {
    const cb = h('input', { type: 'checkbox', checked: isDone(r.u), 'aria-label': t('markHandled', { u: r.u }) });
    cb.addEventListener('change', () => {
      setDone(r.u, cb.checked);
      row.classList.toggle('done', cb.checked);
      if (state.hideDone && cb.checked) { row.remove(); if (!ui.list.children.length) renderList(); }
    });
    row.append(h('label', { class: 'chk' }, cb));
  }
  row.append(avatarNode(r));
  row.append(h('div', { class: 'who' },
    h('a', { class: 'handle', href: 'https://www.instagram.com/' + encodeURIComponent(r.u) + '/', target: '_blank', rel: 'noopener noreferrer' }, '@' + r.u, h('span', { class: 'arrow' }, '↗')),
    r.name ? h('div', { class: 'name', title: r.name }, r.name) : null,
    sinceNode(r.u)));
  const acts = h('span', { class: 'acts' });
  row.acts = acts; // every button of the row goes in here, so they wrap together (see actsOf)
  if (r.ver) row.append(h('span', { class: 'tag ver' }, t('verifiedTag')));
  if (r.priv) row.append(h('span', { class: 'tag' }, t('privateTag')));
  const cnt = state.tab !== 'changes' ? state.counts[r.u] : null;
  if (cnt) {
    const odds = followBackOdds(cnt);
    const title = t('countsTitle', { fw: num(cnt.fw), fg: num(cnt.fg) }) + (odds === 'low' ? ' · ' + t('oddsLow') : odds === 'good' ? ' · ' + t('oddsGood') : '');
    row.append(h('span', { class: 'chip cnt' + (odds === 'low' ? ' warn' : odds === 'good' ? ' good' : ''), title }, shortNum(cnt.fw) + ' · ' + shortNum(cnt.fg)));
  }
  if (state.tab !== 'changes' && state.left.has(r.u)) {
    const stillFollowsYou = !!(state.snap && state.snap.followers.some((x) => x.u === r.u));
    row.append(h('span', { class: 'chip warn' }, t(stillFollowsYou ? 'leftBackChip' : 'leftChip', { d: fmtMD(state.left.get(r.u)) })));
  }
  if (state.tab !== 'changes' && state.loops.has(r.u)) row.append(h('span', { class: 'chip' }, t('loopChip', { d: fmtMD(state.loops.get(r.u).followedAt) })));
  if (state.tab !== 'changes' && state.react && state.react.has(r.u)) row.append(h('span', { class: 'chip' }, t('reactChip', { d: fmtMD(state.react.get(r.u).goneAt) })));
  if (withCheck && state.tab === 'notback' && r.id) {
    // Two taps within four seconds: the first arms the button, the second unfollows.
    const ub = h('button', { class: 'unf', type: 'button', title: t('unfollowTitle') }, t('unfollow'));
    let armed = 0;
    ub.addEventListener('click', () => {
      if (armed && Date.now() - armed < 4000) { armed = 0; unfollowRow(r, ub); return; }
      armed = Date.now();
      ub.classList.add('arm');
      ub.textContent = t('unfollowConfirm');
      setTimeout(() => { if (armed && Date.now() - armed >= 3900) { armed = 0; ub.classList.remove('arm'); ub.textContent = t('unfollow'); } }, 4000);
    });
    acts.append(ub);
  }
  if (withCheck && state.tab === 'fans' && r.id) {
    // Follow back: the same two-tap arming, spacing and caps as Unfollow.
    const fb = h('button', { class: 'unf follow', type: 'button', title: t('followTitle') }, t('follow'));
    let armed = 0;
    fb.addEventListener('click', () => {
      if (armed && Date.now() - armed < 4000) { armed = 0; followRow(r, row, fb); return; }
      armed = Date.now();
      fb.classList.add('arm');
      fb.textContent = t('unfollowConfirm');
      setTimeout(() => { if (armed && Date.now() - armed >= 3900) { armed = 0; fb.classList.remove('arm'); fb.textContent = t('follow'); } }, 4000);
    });
    acts.append(fb);
  }
  if (withCheck) {
    const on = isProtected(r.u);
    const pb = h('button', { class: 'protect' + (on ? ' on' : ''), type: 'button', title: t('protectTitle') }, on ? t('protectedLabel') : t('protect'));
    pb.addEventListener('click', () => {
      const now = !isProtected(r.u);
      setProtected(r.u, now);
      pb.classList.toggle('on', now);
      pb.textContent = now ? t('protectedLabel') : t('protect');
      applyTiles();
      if (picking) { state.picked.delete(r.u); renderList(); return; }
      if (state.tab === 'notback' && now && !state.showProtected) { row.remove(); if (!ui.list.children.length) renderList(); }
    });
    acts.append(pb);
  }
  if (withCheck) {
    // The lists come from the last check; this asks Instagram about this one account right now.
    const vb = h('button', { class: 'verify', type: 'button', title: t('verifyTitle') }, t('verify'));
    vb.addEventListener('click', () => verifyRow(r, row, vb));
    acts.append(vb);
  }
  if (acts.childElementCount) row.append(acts);
  return row;
}
// The buttons a list adds to a row after rowNode() join the same end-of-row group.
function actsOf(row) {
  if (!row.acts) row.acts = h('span', { class: 'acts' });
  if (row.acts.parentNode !== row) row.append(row.acts);
  return row.acts;
}
async function verifyRow(r, row, btn) {
  if (btn.disabled) return;
  if (Date.now() < state.cooldownUntil) { toast(t('pillPaused', { t: fmtT(state.cooldownUntil) })); return; }
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = t('pillChecking');
  const key = state.uid + ':' + r.u;
  try {
    const cached = relCache.get(key);
    const rel = cached && Date.now() - cached.at < REL_TTL_MS ? cached.rel : await fetchRelationship(r.u);
    relCache.set(key, { at: Date.now(), rel });
    const they = rel.followsYou ? t('liveFollowsYou') : rel.theyRequested ? t('liveTheyRequested') : t('liveNotFollowsYou');
    const you = rel.youFollow ? t('liveYouFollow') : rel.youRequested ? t('liveYouRequested') : t('liveYouNot');
    let chip = row.querySelector('.chip.live');
    if (!chip) { chip = h('span', { class: 'chip live' }); row.insertBefore(chip, row.acts && row.acts.parentNode === row ? row.acts : null); }
    chip.textContent = t('liveChip', { a: they, b: you });
    chip.classList.toggle('good', !!(rel.followsYou && rel.youFollow));
  } catch (e) {
    if (e instanceof RateLimited) { state.cooldownUntil = Date.now() + REL_COOLDOWN_MS; saveUi(); }
    toast(t('liveFailed', { r: e && e.message ? e.message : String(e) }));
  } finally {
    btn.textContent = label;
    btn.disabled = false;
  }
}
// The rows of the current list tab after every filter: search, protected, handled, account kind.
function listRows() {
  let rows = visible(state.lists[state.tab]);
  if (state.tab === 'notback' && !state.showProtected) rows = rows.filter((r) => !isProtected(r.u));
  if ((state.tab === 'notback' || state.tab === 'fans') && state.onlyLeft) rows = rows.filter((r) => state.left.has(r.u));
  if (state.hideDone) rows = rows.filter((r) => !isDone(r.u));
  if (state.kind !== 'all') rows = rows.filter((r) => matchesKind(r, state.kind));
  return sorted(rows);
}
const sorted = (rows) => sortRows(rows, state.sort, state.counts, (u) => sinceOf(state.dates, state.tab === 'fans' ? 'followers' : 'following', u));
// Long lists are drawn a chunk at a time: the next one when the end of the list comes near. Drawing the same
// list again (after an action) draws as many rows as before, so the scroll position holds.
const CHUNK = 100;
const feed = { box: null, items: [], make: null, i: 0, key: '' };
let moreWatch = null; // made once the panel exists: it watches inside the panel's own scrolling box
function fillRows(box, items, make) {
  const key = [state.uid, state.tab, state.q, state.kind, state.sort, state.evFilter].join('|');
  const keep = feed.key === key ? feed.i : 0;
  if (!moreWatch && typeof IntersectionObserver === 'function') moreWatch = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) drawMore(CHUNK); }, { root: ui.body, rootMargin: '600px' });
  Object.assign(feed, { box, items, make, i: 0, key });
  box.replaceChildren();
  drawMore(Math.max(CHUNK, keep));
}
function drawMore(n) {
  const end = moreWatch ? Math.min(feed.i + n, feed.items.length) : feed.items.length;
  const part = document.createDocumentFragment();
  while (feed.i < end) part.append(feed.make(feed.items[feed.i++]));
  feed.box.append(part);
  ui.more.hidden = feed.i >= feed.items.length;
  // Observed again each time: the observer only reports a change, and the end may still be in view.
  if (moreWatch) { moreWatch.unobserve(ui.more); if (!ui.more.hidden) moreWatch.observe(ui.more); }
}
function renderProtected() {
  ui.listTitle.textContent = t('protectedTitle');
  const names = Object.keys(state.white).sort();
  fillRows(ui.protList, names, (u) => {
    const row = rowNode(lookupRecord(u) || { u, name: '', priv: false, ver: false, pic: '' }, false);
    actsOf(row).append(h('button', { class: 'verify', type: 'button', onclick: () => { setProtected(u, false); applyTiles(); renderList(); } }, t('remove')));
    return row;
  });
  ui.protList.hidden = names.length === 0;
  ui.protEmpty.hidden = names.length !== 0;
  ui.protEmpty.textContent = t('protectedEmpty');
}
// One row per request you sent: when, a live "still pending?" check, and a cancel under the action limits.
function renderPending() {
  const rows = visible(state.pending);
  ui.listTitle.textContent = t('pendingTitle') + (state.pending.length ? ' · ' + num(state.pending.length) : '');
  fillRows(ui.list, rows, (p) => {
    const rec = Object.assign({ u: p.u, name: '', priv: true, ver: false, pic: '' }, lookupRecord(p.u) || {}, p);
    const row = rowNode(rec, false);
    row.append(h('span', { class: 'chip' }, t('pendingChip', { d: fmtMD(p.ts) })));
    const sb = h('button', { class: 'verify', type: 'button', title: t('stillPendingTitle') }, t('stillPending'));
    sb.addEventListener('click', () => checkPendingRow(p, row, sb));
    actsOf(row).append(sb, armedButton('unf', t('cancelReq'), t('cancelTitle'), (btn) => cancelRow(p, row, btn)));
    return row;
  });
  ui.list.hidden = rows.length === 0;
  ui.empty.hidden = rows.length !== 0;
  if (!rows.length) ui.empty.textContent = state.pending.length ? t('noMatch', { q: state.q.trim() }) : t('pendingEmpty');
}
const ACT_KEY = { unfollow: 'actUnfollow', follow: 'actFollow', request: 'actRequest', cancel: 'actCancel' };
function renderActions() {
  const rows = visible(state.log).slice().reverse();
  ui.listTitle.textContent = t('logTitle') + (state.log.length ? ' · ' + num(state.log.length) : '');
  fillRows(ui.list, rows, (e) => {
    const row = rowNode(Object.assign({ u: e.u, name: e.name, priv: e.priv, ver: false, pic: e.pic || '', id: e.id }, lookupRecord(e.u) || {}, { id: e.id || (lookupRecord(e.u) || {}).id || '' }), false);
    row.append(h('span', { class: 'chip ' + (e.type === 'unfollow' || e.type === 'cancel' ? 'warn' : 'good') }, t(ACT_KEY[e.type] || 'actFollow', { d: fmtWhen(e.at) })));
    if (e.undone) row.append(h('span', { class: 'chip muted' }, t('undone', { d: fmtWhen(e.undone) })));
    else if (UNDO[e.type]) actsOf(row).append(armedButton('unf undo', t('undo'), t('undoTitle'), (btn) => undoRow(e, row, btn)));
    return row;
  });
  ui.list.hidden = rows.length === 0;
  ui.empty.hidden = rows.length !== 0;
  if (!rows.length) ui.empty.textContent = state.log.length ? t('noMatch', { q: state.q.trim() }) : t('logEmpty');
}
// A button that needs two taps within four seconds: the first arms it, the second runs the action.
function armedButton(cls, label, title, run) {
  const b = h('button', { class: cls, type: 'button', title }, label);
  let armed = 0;
  b.addEventListener('click', () => {
    if (armed && Date.now() - armed < 4000) { armed = 0; b.classList.remove('arm'); b.textContent = label; run(b); return; }
    armed = Date.now();
    b.classList.add('arm');
    b.textContent = t('unfollowConfirm');
    setTimeout(() => { if (armed && Date.now() - armed >= 3900) { armed = 0; b.classList.remove('arm'); b.textContent = label; } }, 4000);
  });
  return b;
}
function renderList() {
  for (const el of ui.tiles.children) el.setAttribute('aria-selected', String(el.dataset.tab === state.tab));
  ui.list.replaceChildren();
  ui.more.hidden = true;
  if (!state.lists) return;
  labelBatch();
  const history = state.tab === 'changes', prot = state.tab === 'protected', pend = state.tab === 'pending', acts = state.tab === 'actions';
  const side = prot || pend || acts;
  ui.chart.hidden = !history;
  ui.evFilter.hidden = !history;
  ui.countsBtn.hidden = history || side || !!state.countsRun;
  ui.back.hidden = !side;
  if (!side) state.back = state.tab;
  ui.showProtectedWrap.hidden = state.tab !== 'notback';
  ui.batchWrap.hidden = state.tab !== 'notback' && !state.batch;
  const leftRows = state.tab === 'fans' ? state.lists.fans.filter((r) => state.left.has(r.u)) : whoLeft(state.lists.notback.filter((r) => !isProtected(r.u)), state.left);
  ui.onlyLeftWrap.hidden = (state.tab !== 'notback' && state.tab !== 'fans') || !leftRows.length;
  if (ui.onlyLeftWrap.hidden && state.onlyLeft) { state.onlyLeft = false; ui.onlyLeft.checked = false; } // a hidden filter must not keep filtering
  ui.share.hidden = side;
  updateFilters();
  ui.prot.hidden = !prot;
  ui.pend.hidden = !pend;
  ui.list.hidden = prot;
  ui.empty.hidden = true;
  if (prot) { renderProtected(); return; }
  if (pend) { renderPending(); return; }
  if (acts) { renderActions(); return; }
  if (history) { renderHistory(); return; }
  const all = state.lists[state.tab];
  const base = state.tab === 'notback' ? all.filter((r) => !isProtected(r.u)) : all;
  const rows = listRows();
  const handled = all.filter((r) => isDone(r.u)).length;
  const protectedN = all.length - base.length;
  const quota = (state.tab === 'notback' || state.tab === 'fans') ? actionQuota() : null;
  ui.listTitle.textContent = t(TABS[state.tab].title, { n: num(base.length), nRaw: base.length })
    + (rows.length !== base.length ? ' · ' + t('showing', { n: num(rows.length) }) : '')
    + (handled ? ' · ' + t('handled', { n: num(handled) }) : '')
    + (protectedN ? ' · ' + t('nProtected', { n: num(protectedN) }) : '')
    + (quota && state.actions.times.length ? ' · ' + t('actionsQuota', { h: num(quota.hourLeft), d: num(quota.dayLeft) }) : '');
  fillRows(ui.list, rows, (r) => rowNode(r, true));
  ui.list.hidden = rows.length === 0;
  ui.empty.hidden = rows.length !== 0;
  if (!rows.length) {
    ui.empty.textContent = all.length === 0 ? t(TABS[state.tab].empty)
      : state.q.trim() ? t('noMatch', { q: state.q.trim() })
      : state.kind !== 'all' ? t('histEmptyFilter')
      : (state.tab === 'notback' && base.length === 0) ? t('allProtected')
      : t('allHandled');
  }
}
