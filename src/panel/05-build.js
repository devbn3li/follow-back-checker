// --- every element of the panel, built once, and its texts in the chosen language
function build() {
  ui.fab = h('button', { class: 'fab', type: 'button' }); // clicks and drags are told apart in wireFabDrag()
  ui.relDot = h('span', { class: 'dot' });
  ui.relName = h('b');
  ui.relText = h('span', { class: 'reltext' });
  ui.rel = h('button', { class: 'rel', type: 'button', hidden: true, onclick: () => recheckRel() }, ui.relDot, ui.relName, ui.relText);
  ui.fabwrap = h('div', { class: 'fabwrap' }, ui.rel, ui.fab);
  ui.me = h('span', { class: 'me' });
  ui.settingsBtn = h('button', { class: 'icon gear', type: 'button', onclick: () => toggleSettings() }, '⚙');
  ui.langBtn = h('button', { class: 'lang', type: 'button', onclick: () => setLang(lang === 'ar' ? 'en' : 'ar') });
  ui.close = h('button', { class: 'icon', type: 'button', onclick: () => toggle(false) }, '×');
  ui.check = h('button', { class: 'btn primary', type: 'button', onclick: () => startCheck() });
  ui.cancel = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => cancelCheck() });
  ui.status = h('div', { class: 'status' });
  ui.ptext = h('div', { class: 'ptext' });
  ui.pfill = h('div', { class: 'pfill' });
  ui.progress = h('div', { class: 'progress', hidden: true }, ui.ptext, h('div', { class: 'pbar' }, ui.pfill));
  ui.error = h('div', { class: 'error', role: 'alert', hidden: true });
  ui.ledger = h('div', { class: 'ledger' });
  ui.tiles = h('div', { class: 'tiles', role: 'tablist' });
  ui.tile = {};
  for (const k of Object.keys(TABS)) {
    const label = h('span', { class: 'label' });
    const value = h('span', { class: 'value' }, '0');
    const sub = h('span', { class: 'sub' });
    const el = h('button', { class: 'tile', type: 'button', role: 'tab', 'data-tab': k, 'aria-selected': 'false', onclick: () => { state.tab = k; renderList(); } }, label, value, sub);
    ui.tile[k] = { el, label, value, sub };
    ui.tiles.append(el);
  }
  ui.search = h('input', { class: 'field', type: 'search', autocomplete: 'off', spellcheck: 'false', oninput: () => { state.q = ui.search.value; renderList(); } });
  ui.hideDone = h('input', { type: 'checkbox', onchange: () => { state.hideDone = ui.hideDone.checked; renderList(); } });
  ui.hideDoneText = h('span');
  ui.hideDoneWrap = h('label', { class: 'chk' }, ui.hideDone, ui.hideDoneText);
  ui.showProtected = h('input', { type: 'checkbox', onchange: () => { state.showProtected = ui.showProtected.checked; renderList(); } });
  ui.showProtectedText = h('span');
  ui.showProtectedWrap = h('label', { class: 'chk', hidden: true }, ui.showProtected, ui.showProtectedText);
  ui.onlyLeft = h('input', { type: 'checkbox', onchange: () => { state.onlyLeft = ui.onlyLeft.checked; renderList(); } });
  ui.onlyLeftText = h('span');
  ui.onlyLeftWrap = h('label', { class: 'chk', hidden: true }, ui.onlyLeft, ui.onlyLeftText);
  ui.share = h('button', { class: 'btn small', type: 'button', onclick: () => openShareCard() });
  ui.kindOpts = ['all', 'verified', 'notVerified', 'private', 'public'].map((v) => h('option', { value: v }));
  ui.kindFilter = h('select', { class: 'field sel', onchange: () => { state.kind = ui.kindFilter.value; renderList(); } }, ui.kindOpts);
  ui.sortOpts = ['name', 'followers', 'ratio', 'since'].map((v) => h('option', { value: v }));
  ui.sortSel = h('select', { class: 'field sel', onchange: () => { state.sort = ui.sortSel.value; renderList(); } }, ui.sortOpts);
  ui.countsBtn = h('button', { class: 'btn small', type: 'button', onclick: () => loadCounts() });
  ui.filterOpts = ['all', 'others', 'gained', 'lost', 'you_followed', 'you_unfollowed', 'deactivated', 'reactivated', 'renamed'].map((v) => h('option', { value: v }));
  ui.evFilter = h('select', { class: 'field sel', hidden: true, onchange: () => { state.evFilter = ui.evFilter.value; renderList(); } }, ui.filterOpts);
  ui.copy = h('button', { class: 'btn small', type: 'button', onclick: () => copyList() });
  ui.download = h('button', { class: 'btn small', type: 'button', onclick: () => downloadCurrent() });
  ui.protectedBtn = h('button', { class: 'btn small', type: 'button', onclick: () => { state.tab = 'protected'; renderList(); } });
  ui.pendingBtn = h('button', { class: 'btn small', type: 'button', onclick: () => { state.tab = 'pending'; renderList(); } });
  ui.logBtn = h('button', { class: 'btn small', type: 'button', onclick: () => { state.tab = 'actions'; renderList(); } });
  ui.batchCount = h('select', { class: 'field sel' }, [25, 50, 100].map((n) => h('option', { value: String(n) }, String(n))));
  ui.batchCount.value = '50';
  ui.batchBtn = h('button', { class: 'btn small', type: 'button', onclick: () => startBatch() });
  ui.pickAll = h('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => pickShown() });
  ui.pickBtn = h('button', { class: 'btn small', type: 'button', onclick: () => setSelecting(!state.selecting) });
  ui.batchWrap = h('span', { class: 'batch', hidden: true }, ui.batchBtn, ui.batchCount, ui.pickAll, ui.pickBtn);
  ui.resumeText = h('span', { class: 'updtext' });
  ui.resumeGo = h('button', { class: 'btn small primary', type: 'button', onclick: () => startBatch(true) });
  ui.resumeDrop = h('button', { class: 'btn small', type: 'button', onclick: () => saveQueue([]) });
  ui.resume = h('div', { class: 'update resume', hidden: true }, ui.resumeText, ui.resumeGo, ui.resumeDrop);
  ui.more = h('div', { class: 'more', hidden: true });
  ui.batchStatus = h('div', { class: 'hint', role: 'status', hidden: true });
  // One row: the search, the filters (folded, with how many are on) and everything else under More.
  ui.filtersBtn = h('button', { class: 'btn small', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'fbc-filters', onclick: () => { state.filtersOpen = !state.filtersOpen; updateFilters(); } });
  ui.filtersClear = h('button', { class: 'btn small', type: 'button', onclick: () => clearFilters() });
  ui.filters = h('div', { class: 'toolbar filters', id: 'fbc-filters', hidden: true }, ui.sortSel, ui.kindFilter, ui.hideDoneWrap, ui.showProtectedWrap, ui.onlyLeftWrap, ui.filtersClear);
  ui.moreBtn = h('button', { class: 'btn small', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'fbc-menu', onclick: () => openMenu(ui.menu.hidden) });
  ui.menuLists = h('div', { class: 'mhead' });
  ui.menuTools = h('div', { class: 'mhead' });
  ui.menu = h('div', { class: 'menu', id: 'fbc-menu', hidden: true, onclick: (e) => { if (e.target.closest('button')) openMenu(false); } },
    ui.menuLists, ui.protectedBtn, ui.pendingBtn, ui.logBtn, ui.menuTools, ui.countsBtn, ui.copy, ui.download, ui.share);
  for (const b of ui.menu.querySelectorAll('button')) b.className = 'mitem';
  ui.countsStop = h('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => loadCounts() }); // the progress of Load counts, whose own button is in the closed menu
  ui.toolbar = h('div', { class: 'toolbar' }, ui.search, ui.evFilter, ui.filtersBtn, h('div', { class: 'morewrap' }, ui.moreBtn, ui.menu));
  ui.listTitle = h('div', { class: 'listtitle' });
  ui.back = h('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => { state.tab = state.back; renderList(); } });
  ui.titleRow = h('div', { class: 'toolbar titlerow' }, ui.listTitle, ui.back);
  ui.chart = h('div', { class: 'charthost', hidden: true });
  // Protected accounts: paste, import, export, and the list itself.
  ui.protHint = h('div', { class: 'hint' });
  ui.protText = h('textarea', { class: 'field area', rows: '3', spellcheck: 'false' });
  ui.protAdd = h('button', { class: 'btn small primary', type: 'button', onclick: () => addProtectedFromText() });
  ui.protFile = h('input', { type: 'file', accept: '.json,.txt,.csv,application/json,text/plain,text/csv', hidden: true, onchange: () => importProtectedFile() });
  ui.protImport = h('button', { class: 'btn small', type: 'button', onclick: () => pickFile(ui.protFile) });
  ui.protExport = h('button', { class: 'btn small', type: 'button', onclick: () => exportProtected() });
  ui.protList = h('div', { class: 'list' });
  ui.protEmpty = h('div', { class: 'empty', hidden: true });
  ui.prot = h('div', { class: 'prot', hidden: true }, ui.protHint, ui.protText, h('div', { class: 'toolbar' }, ui.protAdd, ui.protImport, ui.protExport, ui.protFile), ui.protList, ui.protEmpty);
  // Pending requests: the hint, the export import, and the list itself.
  ui.pendHint = h('div', { class: 'hint' });
  ui.pendFile = h('input', { type: 'file', accept: '.zip,.json,.html,.htm,.txt,application/zip,application/x-zip-compressed,application/json,text/html,text/plain', hidden: true, onchange: () => importPendingFile() });
  ui.pendImport = h('button', { class: 'btn small', type: 'button', onclick: () => pickFile(ui.pendFile) });
  ui.pend = h('div', { class: 'prot', hidden: true }, ui.pendHint, h('div', { class: 'toolbar' }, ui.pendImport, ui.pendFile));
  // Settings: the automatic check, the app's reminder, and the export import for exact follow dates.
  ui.settingsTitle = h('div', { class: 'stitle' });
  ui.autoCheck = h('input', { type: 'checkbox', onchange: () => { state.autoCheck = ui.autoCheck.checked; saveUi(); maybeAutoCheck(); } });
  ui.autoCheckText = h('span');
  ui.reminder = h('input', { type: 'checkbox', onchange: () => setReminder(ui.reminder.checked) });
  ui.reminderText = h('span');
  const app = hostApp();
  ui.reminderWrap = h('label', { class: 'chk', hidden: !(app && typeof app.setReminder === 'function') }, ui.reminder, ui.reminderText);
  if (app && typeof app.reminderEnabled === 'function') { try { ui.reminder.checked = app.reminderEnabled() !== false; } catch (e) { ui.reminder.checked = true; } }
  ui.speedOpts = Object.keys(SPEEDS).map((v) => h('option', { value: v }));
  ui.speedSel = h('select', { class: 'field sel', onchange: () => { state.speed = SPEEDS[ui.speedSel.value] ? ui.speedSel.value : 'safe'; saveUi(); updateSpeedHint(); renderList(); } }, ui.speedOpts);
  ui.speedText = h('span');
  ui.speedHint = h('div', { class: 'hint' });
  ui.showFab = h('input', { type: 'checkbox', checked: true, onchange: () => { state.showFab = ui.showFab.checked; saveUi(); applyFab(); } });
  ui.showFabText = h('span');
  ui.showFabWrap = h('label', { class: 'chk', hidden: RUNTIME !== 'extension' }, ui.showFab, ui.showFabText); // only the extension has another way in: its toolbar icon
  ui.fabHint = h('div', { class: 'hint' });
  ui.datesHint = h('div', { class: 'hint' });
  ui.datesFile = h('input', { type: 'file', accept: '.zip,.json,.html,.htm,application/zip,application/x-zip-compressed,application/json,text/html', hidden: true, onchange: () => importDatesFile() });
  ui.datesImport = h('button', { class: 'btn small', type: 'button', onclick: () => pickFile(ui.datesFile) });
  ui.datesStatus = h('div', { class: 'hint' });
  ui.backupHint = h('div', { class: 'hint' });
  ui.backupFile = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restoreBackup() });
  ui.backupBtn = h('button', { class: 'btn small', type: 'button', onclick: () => saveBackup() });
  ui.restoreBtn = h('button', { class: 'btn small', type: 'button', onclick: () => pickFile(ui.backupFile) });
  // Instagram changed something: the notice, a read-only test, and the report, shown before it is copied.
  ui.healthText = h('span', { class: 'updtext' });
  ui.healthShow = h('button', { class: 'btn small primary', type: 'button', onclick: () => openReport() });
  ui.healthHide = h('button', { class: 'btn small', type: 'button', onclick: () => { health = Object.assign({}, health, { hide: brokenParts(health).join() }); showHealth(); } });
  ui.health = h('div', { class: 'update health', role: 'alert', hidden: true }, ui.healthText, ui.healthShow, ui.healthHide);
  ui.testHint = h('div', { class: 'hint' });
  ui.testBtn = h('button', { class: 'btn small', type: 'button', onclick: () => testAccess() });
  ui.reportBtn = h('button', { class: 'btn small', type: 'button', onclick: () => openReport() });
  ui.testStatus = h('div', { class: 'hint', role: 'status', hidden: true });
  ui.reportHint = h('div', { class: 'hint' });
  ui.reportText = h('textarea', { class: 'field area', rows: '9', readonly: true, spellcheck: 'false' });
  ui.reportCopy = h('button', { class: 'btn small primary', type: 'button', onclick: () => copyText(ui.reportText.value, t('reportCopied')) });
  ui.reportIssue = h('button', { class: 'btn small', type: 'button', onclick: () => openLink(ISSUES + '?title=' + encodeURIComponent('Not working: ' + (brokenParts(health).join(', ') || 'please describe')) + '&body=' + encodeURIComponent('```\n' + ui.reportText.value + '\n```\n')) });
  ui.reportClose = h('button', { class: 'btn small', type: 'button', onclick: () => { ui.report.hidden = true; } });
  ui.report = h('div', { class: 'settings report', hidden: true }, ui.reportHint, ui.reportText, h('div', { class: 'toolbar' }, ui.reportCopy, ui.reportIssue, ui.reportClose));
  ui.picStatus = h('div', { class: 'hint', hidden: true });
  ui.settings = h('div', { class: 'settings', hidden: true }, ui.settingsTitle, h('label', { class: 'chk' }, ui.autoCheck, ui.autoCheckText), ui.reminderWrap, h('label', { class: 'chk' }, ui.speedText, ui.speedSel), ui.speedHint, ui.showFabWrap, ui.fabHint, ui.datesHint, h('div', { class: 'toolbar' }, ui.datesImport, ui.datesFile), ui.datesStatus, ui.backupHint, h('div', { class: 'toolbar' }, ui.backupBtn, ui.restoreBtn, ui.backupFile), ui.testHint, h('div', { class: 'toolbar' }, ui.testBtn, ui.reportBtn), ui.testStatus, ui.picStatus);
  // Update notice: shown when GitHub's latest release is newer than what runs here.
  ui.updText = h('span', { class: 'updtext' });
  ui.updGet = h('button', { class: 'btn small primary', type: 'button', onclick: () => openUpdate() });
  ui.updLater = h('button', { class: 'btn small', type: 'button', onclick: () => dismissUpdate() });
  ui.update = h('div', { class: 'update', hidden: true }, ui.updText, ui.updGet, ui.updLater);
  ui.list = h('div', { class: 'list' });
  ui.empty = h('div', { class: 'empty', hidden: true });
  ui.notice = h('div', { class: 'notice', hidden: true });
  ui.results = h('div', { class: 'results', hidden: true }, ui.ledger, ui.notice, ui.resume, ui.tiles, ui.toolbar, ui.filters, ui.batchWrap, ui.countsStop, ui.batchStatus, ui.titleRow, ui.chart, ui.prot, ui.pend, ui.list, ui.more);
  ui.toast = h('div', { class: 'toast', role: 'status', hidden: true });
  ui.modalTitle = h('div', { class: 'mtitle' });
  ui.modalText = h('div', { class: 'mtext' });
  ui.modalOk = h('button', { class: 'btn primary', type: 'button' });
  ui.modalCancel = h('button', { class: 'btn', type: 'button' });
  ui.modal = h('div', { class: 'modal', role: 'dialog', hidden: true }, h('div', { class: 'box' }, ui.modalTitle, ui.modalText, h('div', { class: 'toolbar' }, ui.modalOk, ui.modalCancel)));
  ui.grip = h('div', { class: 'grip' });
  ui.foot = h('footer', { class: 'foot' });
  ui.body = h('div', { class: 'body' }, ui.results, ui.empty);
  ui.drawer = h('section', { class: 'drawer', role: 'dialog', 'aria-label': 'Follow Back Checker', hidden: true },
    ui.grip,
    h('header', { class: 'head' }, h('div', { class: 'headl' }, h('span', { class: 'title' }, 'Follow Back Checker'), ui.me), h('div', { class: 'headr' }, ui.settingsBtn, ui.langBtn, ui.close)),
    h('div', { class: 'controls' }, ui.check, ui.cancel, ui.status),
    ui.settings,
    ui.health,
    ui.report,
    ui.update,
    ui.progress,
    ui.error,
    ui.body,
    ui.foot,
    ui.toast,
    ui.modal,
  );
  // Picture viewer: the thumbnail first, the full size on request, and a save button.
  ui.lbImg = h('img', { class: 'lbimg', alt: '' });
  ui.lbName = h('div', { class: 'lbname' });
  ui.lbFull = h('button', { class: 'btn small', type: 'button', onclick: () => loadFullSize() });
  ui.lbSave = h('button', { class: 'btn small primary', type: 'button', onclick: () => saveCurrentImage() });
  ui.lbClose = h('button', { class: 'btn small', type: 'button', onclick: () => closeLightbox() });
  ui.lbShowName = h('input', { type: 'checkbox', checked: true, onchange: () => renderShareCard() });
  ui.lbShowNameText = h('span');
  ui.lbOpt = h('label', { class: 'lbopt', hidden: true }, ui.lbShowName, ui.lbShowNameText);
  ui.lightbox = h('div', { class: 'lightbox', hidden: true, onclick: (e) => { if (e.target === ui.lightbox) closeLightbox(); } },
    h('div', { class: 'lbbox' }, ui.lbImg, ui.lbName, ui.lbOpt, h('div', { class: 'lbbar' }, ui.lbFull, ui.lbSave, ui.lbClose)));
  root.append(ui.fabwrap, ui.drawer, ui.lightbox);
  root.addEventListener('click', (e) => { if (!ui.menu.hidden && !ui.menu.parentNode.contains(e.target)) openMenu(false); });
  relabel();
  wireResize();
  wireFabDrag();
  applyWidth(state.width);
  storageGet([UI_KEY]).then((r) => {
    applyPrefs(r[UI_KEY]);
    prefsLoaded();
    checkForUpdate();
  });
}
function applyPrefs(saved) {
  const prefs = saved && typeof saved === 'object' ? saved : {};
  state.width = applyWidth(typeof prefs.width === 'number' ? prefs.width : WIDTH.def);
  if (typeof prefs.cooldownUntil === 'number' && prefs.cooldownUntil > Date.now()) state.cooldownUntil = prefs.cooldownUntil;
  if (typeof prefs.countsPausedUntil === 'number' && prefs.countsPausedUntil > Date.now()) state.countsPausedUntil = prefs.countsPausedUntil;
  if ((prefs.lang === 'ar' || prefs.lang === 'en') && prefs.lang !== lang) setLang(prefs.lang, true);
  state.autoCheck = typeof prefs.autoCheck === 'boolean' ? prefs.autoCheck : autoCheckDefault(HOST);
  ui.autoCheck.checked = state.autoCheck;
  state.speed = SPEEDS[prefs.speed] ? prefs.speed : 'safe';
  ui.speedSel.value = state.speed;
  updateSpeedHint();
  state.showFab = prefs.showFab !== false;
  ui.showFab.checked = state.showFab;
  const p = prefs.fabPos;
  state.fabPos = p && (p.side === 'l' || p.side === 'r') && Number.isFinite(p.x) && Number.isFinite(p.b) ? { side: p.side, x: p.x, b: p.b } : null;
  applyFab();
  const upd = prefs.upd && typeof prefs.upd === 'object' ? prefs.upd : {};
  state.upd = { at: Number(upd.at) || 0, seen: typeof upd.seen === 'string' ? upd.seen : '', rel: upd.rel && typeof upd.rel === 'object' ? upd.rel : null };
}
// Every static label, in the current language; dynamic text is rebuilt by applySnapshot().
function relabel() {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  host.setAttribute('data-lang', lang);
  ui.drawer.setAttribute('dir', dir);
  ui.fabwrap.setAttribute('dir', dir);
  ui.fab.textContent = t('fab');
  ui.langBtn.textContent = t('langToggle');
  ui.settingsBtn.title = t('settings');
  ui.settingsBtn.setAttribute('aria-label', t('settings'));
  ui.settingsTitle.textContent = t('settings');
  ui.autoCheckText.textContent = t('autoCheck', { d: Math.round(AUTO.maxAgeMs / 86400000) });
  ui.reminderText.textContent = t('reminder');
  ui.datesHint.textContent = t('datesHint');
  ui.speedText.textContent = t('speedLabel');
  const speedKeys = { safe: 'speedSafe', medium: 'speedMedium', fast: 'speedFast' };
  ui.speedOpts.forEach((o) => { o.textContent = t(speedKeys[o.value]); });
  updateSpeedHint();
  ui.showFabText.textContent = t('showFab');
  ui.fabHint.textContent = t(RUNTIME === 'extension' ? 'fabHintExt' : 'fabHint');
  ui.fab.title = t('fabDrag');
  ui.batchCount.title = t('batchCountTitle');
  ui.batchCount.setAttribute('aria-label', t('batchCountTitle'));
  labelBatch();
  ui.pickAll.textContent = t('pickAll');
  ui.resumeGo.textContent = t('resumeGo');
  ui.resumeDrop.textContent = t('resumeDrop');
  ui.datesImport.textContent = t('datesImport');
  ui.healthShow.textContent = ui.reportBtn.textContent = t('reportShow');
  ui.healthHide.textContent = t('hide');
  ui.testHint.textContent = t('testHint');
  ui.testBtn.textContent = t('testBtn');
  ui.reportHint.textContent = t('reportHint');
  ui.reportCopy.textContent = t('reportCopy');
  ui.reportIssue.textContent = t('reportIssue');
  ui.reportClose.textContent = t('close');
  drawHealth();
  ui.backupHint.textContent = t('backupHint');
  ui.backupBtn.textContent = t('backupBtn');
  ui.restoreBtn.textContent = t('restoreBtn');
  ui.updGet.textContent = t('updGet');
  ui.updLater.textContent = t('updLater');
  updateDatesStatus();
  updatePicStatus();
  showUpdate();
  ui.close.setAttribute('aria-label', t('close'));
  ui.check.textContent = t('checkNow');
  ui.cancel.textContent = t('cancel');
  ui.search.placeholder = t('searchPh');
  ui.search.setAttribute('aria-label', t('searchPh'));
  ui.hideDoneText.textContent = t('hideHandled');
  ui.copy.textContent = t('copyUsernames');
  ui.moreBtn.textContent = t('more');
  ui.menuLists.textContent = t('menuLists');
  ui.menuTools.textContent = t('menuTools');
  ui.filtersClear.textContent = t('filtersClear');
  ui.back.textContent = t('backToList');
  updateFilters();
  const optKeys = ['filterAll', 'filterOthers', 'filterGained', 'filterLost', 'filterYouFollowed', 'filterYouUnfollowed', 'filterDeactivated', 'filterReactivated', 'filterRenamed'];
  ui.filterOpts.forEach((o, i) => { o.textContent = t(optKeys[i]); });
  for (const k of Object.keys(TABS)) ui.tile[k].label.textContent = t(TABS[k].label);
  ui.showProtectedText.textContent = t('showProtected');
  ui.onlyLeftText.textContent = t('onlyLeft');
  ui.share.textContent = t('share');
  ui.lbShowNameText.textContent = t('showName');
  const kindKeys = ['kindAll', 'kindVerified', 'kindNotVerified', 'kindPrivate', 'kindPublic'];
  ui.kindOpts.forEach((o, i) => { o.textContent = t(kindKeys[i]); });
  const sortKeys = ['sortName', 'sortFollowers', 'sortRatio', 'sortSince'];
  ui.sortOpts.forEach((o, i) => { o.textContent = t(sortKeys[i]); });
  ui.countsBtn.title = t('loadCountsTitle', { n: COUNTS.max });
  ui.countsBtn.textContent = t('loadCounts');
  ui.download.textContent = t('download');
  ui.protAdd.textContent = t('add');
  ui.protImport.textContent = t('importBtn');
  ui.protExport.textContent = t('exportBtn');
  ui.protText.placeholder = t('protectedPlaceholder');
  ui.protHint.textContent = t('protectedHint');
  updateProtectedBtn();
  ui.pendHint.textContent = t('pendingHint');
  ui.pendImport.textContent = t('importBtn');
  updateSideBtns();
  ui.lbFull.textContent = t('lbFull');
  ui.lbSave.textContent = t('lbSave');
  ui.lbClose.textContent = t('close');
  ui.foot.textContent = t('footer');
  ui.grip.title = t('gripTitle');
  ui.rel.title = t('pillTitle');
}
