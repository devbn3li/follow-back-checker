// --- history tab: the chart and the event log
const EV = {
  gained: { key: 'evGained', cls: 'good' },
  lost: { key: 'evLost', cls: 'warn' },
  you_followed: { key: 'evYouFollowed', cls: '' },
  you_unfollowed: { key: 'evYouUnfollowed', cls: '' },
  deactivated: { key: 'evDeactivated', cls: '' },
  reactivated: { key: 'evReactivated', cls: 'good' },
  renamed: { key: 'evRenamed', cls: '' },
};
function filteredEvents() {
  let evs = state.hist && Array.isArray(state.hist.events) ? state.hist.events : [];
  const f = state.evFilter;
  if (f === 'others') evs = evs.filter((e) => e.type === 'gained' || e.type === 'lost' || e.type === 'deactivated' || e.type === 'reactivated');
  else if (f !== 'all') evs = evs.filter((e) => e.type === f);
  return visible(evs);
}
function renderHistory() {
  const hist = state.hist && Array.isArray(state.hist.points) ? state.hist : { points: [], events: [] };
  const pts = hist.points;
  ui.chart.replaceChildren(buildStats(computeStats(pts, Date.now())), buildChart(pts));
  const all = Array.isArray(hist.events) ? hist.events : [];
  const gained = all.filter((e) => e.type === 'gained').length;
  const lost = all.filter((e) => e.type === 'lost').length;
  ui.listTitle.textContent = pts.length
    ? t('histSince', { date: fmtMD(pts[0].at), n: num(pts.length), nRaw: pts.length, g: num(gained), l: num(lost) })
    : t('titleHistory');
  const groups = groupEvents(filteredEvents());
  let total = 0;
  const items = []; // a heading per check, then its events
  for (const g of groups) {
    total += g.events.length;
    const parts = [];
    if (g.gained) parts.push(t('histGained', { n: num(g.gained) }));
    if (g.lost) parts.push(t('histLost', { n: num(g.lost) }));
    if (g.youFollowed) parts.push(t('histYouFollowed', { n: num(g.youFollowed) }));
    if (g.youUnfollowed) parts.push(t('histYouUnfollowed', { n: num(g.youUnfollowed) }));
    if (g.deactivated) parts.push(t('histDeactivated', { n: num(g.deactivated) }));
    if (g.reactivated) parts.push(t('histReactivated', { n: num(g.reactivated) }));
    if (g.renamed) parts.push(t('histRenamed', { n: num(g.renamed) }));
    items.push({ head: fmtDT(g.at) + ' · ' + parts.join(' · ') }, ...g.events);
  }
  fillRows(ui.list, items, (e) => {
    if (e.head) return h('div', { class: 'group' }, e.head);
    const row = rowNode({ u: e.u, name: e.name, priv: e.priv }, false);
    const ev = EV[e.type] || { key: 'evUnknown', cls: '' };
    row.append(h('span', { class: 'chip ' + ev.cls }, t(ev.key, { u: e.from || '' })));
    return row;
  });
  ui.list.hidden = total === 0;
  ui.empty.hidden = total !== 0;
  if (!total) {
    ui.empty.textContent = pts.length < 2 ? t('histEmptyFirst')
      : (state.q.trim() || state.evFilter !== 'all') ? t('histEmptyFilter') : t('histEmptyNone');
  }
}
// Four small numbers above the chart: follow-back rate, this week, best and worst check.
function buildStats(s) {
  const wrap = h('div', { class: 'stats' });
  if (!s) return wrap;
  const signed = (v) => (v >= 0 ? '+' : '−') + num(Math.abs(v));
  const stat = (value, label) => h('div', { class: 'stat' }, h('div', { class: 'value' }, value), h('div', { class: 'label' }, label));
  wrap.append(stat(s.rate + '%', t('statRate')));
  wrap.append(s.week ? stat(signed(s.week.followers), t('statWeek', { since: fmtMD(s.week.since) })) : stat('—', t('statNeedMore')));
  wrap.append(s.best ? stat(signed(s.best.delta), t('statBest', { d: fmtMD(s.best.at) })) : stat('—', t('statNeedMore')));
  wrap.append(s.worst ? stat(signed(s.worst.delta), t('statWorst', { d: fmtMD(s.worst.at) })) : stat('—', t('statNeedMore')));
  return wrap;
}
const SVG_NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  if (text != null) el.textContent = text;
  return el;
}
// Followers and following over time: one scale (both are counts of accounts), two lines,
// end labels on each line, a legend, and a hover crosshair with the numbers for that check.
function buildChart(points) {
  const wrap = h('div', { class: 'chart' });
  if (points.length < 2) {
    wrap.append(h('div', { class: 'cnote' }, t(points.length === 1 ? 'chartOne' : 'chartNone')));
    return wrap;
  }
  const W = Math.max(300, (ui.body.clientWidth || state.width) - 34), H = 190;
  const m = { l: 42, r: 110, t: 12, b: 26 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const t0 = points[0].at, t1 = points[points.length - 1].at, span = Math.max(1, t1 - t0);
  const ticks = niceTicks(Math.max(1, ...points.map((p) => Math.max(p.followers, p.following))), 3);
  const top = ticks[ticks.length - 1];
  const x = (tm) => m.l + ((tm - t0) / span) * iw;
  const y = (v) => m.t + ih - (v / top) * ih;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': t('chartAria') });
  for (const v of ticks) {
    svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'grid' }));
    svg.append(s('text', { x: m.l - 6, y: y(v) + 4, class: 'ax', 'text-anchor': 'end' }, num(v)));
  }
  svg.append(s('text', { x: m.l, y: H - 8, class: 'ax' }, fmtMD(t0)));
  svg.append(s('text', { x: W - m.r, y: H - 8, class: 'ax', 'text-anchor': 'end' }, fmtMD(t1)));
  const series = [['followers', 's1', t('chartFollowers')], ['following', 's2', t('chartFollowing')]];
  const last = points[points.length - 1];
  const ends = [];
  for (const [key, cls, label] of series) {
    const d = points.map((p, i) => (i ? 'L' : 'M') + x(p.at).toFixed(1) + ' ' + y(p[key]).toFixed(1)).join(' ');
    svg.append(s('path', { d, class: 'line ' + cls }));
    svg.append(s('circle', { cx: x(last.at), cy: y(last[key]), r: 3.5, class: 'end ' + cls }));
    ends.push({ cls, label, yy: y(last[key]), v: last[key] });
  }
  ends.sort((a, b) => a.yy - b.yy);
  if (ends[1].yy - ends[0].yy < 14) { const mid = (ends[0].yy + ends[1].yy) / 2; ends[0].yy = mid - 7; ends[1].yy = mid + 7; }
  for (const e of ends) {
    svg.append(s('circle', { cx: W - m.r + 10, cy: e.yy, r: 3, class: 'end ' + e.cls }));
    svg.append(s('text', { x: W - m.r + 17, y: e.yy + 4, class: 'lbl' }, `${e.label} ${num(e.v)}`));
  }
  const cross = s('line', { x1: 0, x2: 0, y1: m.t, y2: m.t + ih, class: 'cross', visibility: 'hidden' });
  const dots = series.map(([, cls]) => s('circle', { r: 4.5, class: 'hdot ' + cls, visibility: 'hidden' }));
  const hit = s('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' });
  svg.append(cross, ...dots, hit);
  const tip = h('div', { class: 'ctip', hidden: true });
  const show = (clientX) => {
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const px = (clientX - r.left) * (W / r.width);
    let best = 0, bd = Infinity;
    points.forEach((p, i) => { const d = Math.abs(x(p.at) - px); if (d < bd) { bd = d; best = i; } });
    const p = points[best], cx = x(p.at);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    dots[0].setAttribute('cx', cx); dots[0].setAttribute('cy', y(p.followers)); dots[0].setAttribute('visibility', 'visible');
    dots[1].setAttribute('cx', cx); dots[1].setAttribute('cy', y(p.following)); dots[1].setAttribute('visibility', 'visible');
    tip.replaceChildren(
      h('div', { class: 'ctipd' }, fmtDT(p.at)),
      h('div', null, t('chartTip1', { a: num(p.followers), b: num(p.following) })),
      h('div', null, t('chartTip2', { a: num(p.notback), b: num(p.mutual) })));
    tip.hidden = false;
    const left = (cx / W) * r.width;
    tip.style.left = Math.max(8, Math.min(left + 12, r.width - 200)) + 'px';
    tip.style.top = '6px';
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); for (const d of dots) d.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  hit.addEventListener('mousemove', (e) => show(e.clientX));
  hit.addEventListener('mouseleave', hide);
  hit.addEventListener('touchstart', (e) => { if (e.touches && e.touches[0]) show(e.touches[0].clientX); }, { passive: true });
  const legend = h('div', { class: 'legend' }, h('span', null, h('i', { class: 's1' }), series[0][2]), h('span', null, h('i', { class: 's2' }), series[1][2]));
  wrap.append(svg, tip, legend);
  return wrap;
}
function rerenderChart() { if (state.tab === 'changes' && state.lists && state.open) renderList(); }
