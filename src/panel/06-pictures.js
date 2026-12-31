// --- picture viewer
const lb = { rec: null, url: '', hd: false };
function openLightbox(rec) {
  if (!rec || !rec.pic) return;
  lb.rec = rec; lb.url = picCandidates(rec.pic)[0] || rec.pic; lb.hd = false; lb.loading = null; lb.card = null;
  ui.lbImg.src = lb.url;
  ui.lbName.textContent = '@' + rec.u;
  ui.lbFull.hidden = true;
  ui.lbOpt.hidden = true;
  ui.lightbox.hidden = false;
  loadFullSize(true); // the lists only carry a 150px thumbnail; fetch the real picture right away
}
function closeLightbox() {
  ui.lightbox.hidden = true;
  if (lb.card && lb.card.url) URL.revokeObjectURL(lb.card.url);
  lb.card = null; // a toBlob still in flight sees this and drops its result
}
// One profile-info request, the same one the site makes, for the large picture. Resolves to
// true once the viewer shows the full size. The button only appears when the automatic load could not run.
function loadFullSize(auto) {
  const rec = lb.rec;
  if (!rec || lb.hd) return Promise.resolve(!!lb.hd);
  if (lb.loading) return lb.loading;
  const showButton = () => { ui.lbFull.hidden = false; ui.lbFull.disabled = false; ui.lbFull.textContent = t('lbFull'); };
  if (Date.now() < state.cooldownUntil) {
    if (!auto) toast(t('pillPaused', { t: fmtT(state.cooldownUntil) }));
    showButton();
    return Promise.resolve(false);
  }
  ui.lbFull.hidden = false;
  ui.lbFull.disabled = true;
  ui.lbFull.textContent = t('pillChecking');
  lb.loading = (async () => {
    try {
      const hd = await fetchHdPicture(rec);
      if (lb.rec !== rec) return false; // another picture was opened meanwhile
      lb.url = hd; lb.hd = true;
      ui.lbImg.src = hd;
      ui.lbFull.hidden = true;
      return true;
    } catch (e) {
      if (e instanceof RateLimited) { state.cooldownUntil = Date.now() + REL_COOLDOWN_MS; saveUi(); }
      if (lb.rec === rec) {
        toast(e instanceof RateLimited ? t('lbSlow', { t: fmtT(state.cooldownUntil) }) : t('lbFullFailed', { r: e && e.message ? e.message : String(e) }));
        showButton();
      }
      return false;
    } finally {
      if (lb.rec === rec) lb.loading = null;
    }
  })();
  return lb.loading;
}
// The large picture: the account-info endpoint first (it carries the full-resolution picture),
// the profile-info endpoint as fallback. Remembered for the session so a picture is asked for once.
const hdCache = new Map();
async function fetchHdPicture(rec) {
  const cached = hdCache.get(rec.u);
  if (cached) return cached;
  let hd = '';
  if (rec.id) {
    try {
      const j = await igGet(API.info(encodeURIComponent(rec.id)));
      const u = j && j.user;
      if (u && u.hd_profile_pic_url_info && typeof u.hd_profile_pic_url_info.url === 'string') hd = u.hd_profile_pic_url_info.url;
      if (!hd && u && Array.isArray(u.hd_profile_pic_versions) && u.hd_profile_pic_versions.length) {
        const best = u.hd_profile_pic_versions.reduce((a, b) => ((b && b.width > (a && a.width || 0)) ? b : a), null);
        if (best && typeof best.url === 'string') hd = best.url;
      }
      if (!hd && u && typeof u.profile_pic_url === 'string') hd = u.profile_pic_url;
    } catch (e) {
      if (e instanceof RateLimited || e instanceof AuthError) throw e;
    }
  }
  if (!hd) {
    const j = await igGet('/api/v1/users/web_profile_info/?username=' + encodeURIComponent(rec.u));
    const u = j && j.data && j.data.user;
    hd = u && typeof u.profile_pic_url_hd === 'string' ? u.profile_pic_url_hd : (u && typeof u.profile_pic_url === 'string' ? u.profile_pic_url : '');
  }
  if (!hd || !/^https:\/\//.test(hd)) throw new Error('no picture');
  hdCache.set(rec.u, hd);
  return hd;
}
// Downloads the full-size picture, fetching it first when the viewer still shows the thumbnail.
async function saveCurrentImage() {
  if (lb.card) { await saveCanvas(lb.card.canvas, 'follow-check-card.png'); return; }
  const rec = lb.rec;
  if (!rec || !lb.url) return;
  ui.lbSave.disabled = true;
  try {
    if (!lb.hd) await loadFullSize(false);
    if (lb.rec !== rec) return;
    await saveImage(lb.url, rec.u + (lb.hd ? '' : '-small') + '.jpg');
  } finally {
    ui.lbSave.disabled = false;
  }
}

// --- share card: a story-sized PNG with the numbers, drawn locally
function shareCardData() {
  const snap = state.snap, L = state.lists;
  if (!snap || !L) return null;
  const stats = computeStats(state.hist && state.hist.points ? state.hist.points : [pointFrom(snap)], Date.now());
  const nf = snap.following.length;
  return {
    me: snap.me || '',
    at: snap.at,
    following: nf,
    followers: snap.followers.length,
    mutual: L.mutual.length,
    notback: L.notback.length,
    rate: nf ? Math.round((100 * L.mutual.length) / nf) : 0,
    week: stats && stats.week ? stats.week : null,
  };
}
function roundRect(g, x, y, w, hgt, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hgt, r);
  g.arcTo(x + w, y + hgt, x, y + hgt, r);
  g.arcTo(x, y + hgt, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function drawShareCard(d, showName) {
  const W = 1080, H = 1920;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const font = (weight, size) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Arabic", "Noto Naskh Arabic", Arial, sans-serif`;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#0E7C7B');
  grad.addColorStop(1, '#0B2B33');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.direction = lang === 'ar' ? 'rtl' : 'ltr';
  g.fillStyle = '#FFFFFF';
  g.font = font(700, 64);
  g.fillText(t('cardTitle'), W / 2, 190);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.font = font(400, 42);
  g.fillText(showName && d.me ? '@' + d.me : t('cardAnon'), W / 2, 262);
  const cardX = 90, cardY = 340, cardW = W - 180, cardH = 1260;
  roundRect(g, cardX, cardY, cardW, cardH, 48);
  g.fillStyle = '#FFFFFF';
  g.fill();
  g.fillStyle = '#0E7C7B';
  g.font = font(800, 220);
  g.fillText(d.rate + '%', W / 2, cardY + 230);
  g.fillStyle = '#5A6772';
  g.font = font(500, 40);
  g.fillText(t('cardRate'), W / 2, cardY + 370);
  const items = [[d.following, t('cardFollowing')], [d.followers, t('cardFollowers')], [d.mutual, t('cardMutual')], [d.notback, t('cardNotback')]];
  const colW = cardW / 2;
  items.forEach(([v, label], i) => {
    const cx = cardX + colW * (i % 2) + colW / 2;
    const cy = cardY + 560 + Math.floor(i / 2) * 290;
    g.fillStyle = '#151D25';
    g.font = font(700, 112);
    g.fillText(num(v), cx, cy);
    g.fillStyle = '#5A6772';
    g.font = font(500, 38);
    g.fillText(label, cx, cy + 92);
  });
  if (d.week) {
    const n = (d.week.followers >= 0 ? '+' : '−') + num(Math.abs(d.week.followers));
    g.fillStyle = d.week.followers >= 0 ? '#1E8E5A' : '#B26A00';
    g.font = font(600, 44);
    g.fillText(t('cardWeek', { n, since: fmtMD(d.week.since) }), W / 2, cardY + 1150);
  }
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.font = font(500, 36);
  g.fillText(fmtMD(d.at) + ' · ' + t('cardFooter'), W / 2, H - 150);
  return c;
}
function renderShareCard() {
  const d = shareCardData();
  if (!d) return;
  let canvas;
  try { canvas = drawShareCard(d, ui.lbShowName.checked); } catch (e) { toast(t('cardFailed')); return; }
  if (lb.card && lb.card.url) URL.revokeObjectURL(lb.card.url);
  lb.card = { canvas, url: '' };
  canvas.toBlob((blob) => {
    if (!blob || !lb.card || lb.card.canvas !== canvas) return;
    lb.card.url = URL.createObjectURL(blob);
    ui.lbImg.src = lb.card.url;
  }, 'image/png');
}
function openShareCard() {
  if (!state.snap || !state.lists) return;
  lb.rec = null; lb.url = ''; lb.hd = false; lb.loading = null; lb.card = null;
  ui.lbImg.removeAttribute('src');
  ui.lbName.textContent = t('cardName');
  ui.lbFull.hidden = true;
  ui.lbOpt.hidden = false;
  ui.lightbox.hidden = false;
  renderShareCard();
  ensureMe().then((got) => { if (got && lb.card) renderShareCard(); });
}
// A check whose account-info request was throttled has no username. Ask once, only when the
// card needs it, and keep the answer with the saved check.
let meLookup = null;
function ensureMe() {
  const snap = state.snap;
  if (!snap || snap.me || !snap.uid) return Promise.resolve(false);
  if (!meLookup) {
    meLookup = igGet(API.info(snap.uid)).then(async (info) => {
      const name = info && info.user && typeof info.user.username === 'string' ? info.user.username : '';
      if (!name || !state.snap || state.snap.uid !== snap.uid) return false;
      state.snap.me = name;
      ui.me.textContent = '@' + name;
      await withWork(async () => {
        if (!state.snap) return;
        state.snap.me = name; // the data was read again, so the name goes on the current copy
        await storageSet({ [acctStoreKey(snap.uid)]: { last: state.snap, prev: slimSnap(state.prev) } });
      }, true);
      return true;
    }).catch(() => false).finally(() => { meLookup = null; });
  }
  return meLookup;
}
// Saves a drawn image: through the Android app when it hosts the page, otherwise as a browser download.
function saveCanvas(canvas, name) {
  return new Promise((resolve) => {
    try {
      const bridge = window.FollowCheckHost;
      if (bridge && typeof bridge.saveBase64 === 'function') {
        const b64 = canvas.toDataURL('image/png').split(',')[1] || '';
        const ok = b64 && bridge.saveBase64(name, 'image/png', b64);
        toast(ok ? t('toastSaved', { name }) : t('toastSaveFailed'));
        resolve(!!ok);
        return;
      }
      if (HOST === 'android') { toast(t('needUpdate')); resolve(false); return; } // an older app build: a WebView cannot download a blob by itself
    } catch (e) { /* fall through to the browser download */ }
    canvas.toBlob((blob) => {
      if (!blob) { toast(t('toastSaveFailed')); resolve(false); return; }
      const obj = URL.createObjectURL(blob);
      const a = h('a', { href: obj, download: name });
      root.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(obj), 2000);
      toast(t('toastSaved', { name }));
      resolve(true);
    }, 'image/png');
  });
}
// Saves a picture: through the Android app when it hosts the page, otherwise as a browser download,
// and if the picture host refuses cross-origin reads, in a new tab to save from there.
async function saveImage(url, name) {
  try {
    const bridge = window.FollowCheckHost;
    if (bridge && typeof bridge.saveUrl === 'function') {
      const ok = bridge.saveUrl(url, name);
      toast(ok ? t('toastSaved', { name }) : t('toastSaveFailed'));
      return;
    }
    if (HOST === 'android') { toast(t('needUpdate')); return; }
  } catch (e) { /* fall through */ }
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    const obj = URL.createObjectURL(blob);
    const a = h('a', { href: obj, download: name });
    root.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(obj), 2000);
    toast(t('toastSaved', { name }));
  } catch (e) {
    const a = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' });
    root.append(a); a.click(); a.remove();
    toast(t('toastImgOpen'));
  }
}
