// --- storage: extension storage when it exists, otherwise the site's localStorage
const cs = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) ? chrome.storage.local : null;
// Where the script runs; the userscript looks like the extension except for the missing extension storage.
const RUNTIME = HOST === 'android' ? 'android' : HOST === 'bookmarklet' ? 'bookmarklet' : cs ? 'extension' : 'userscript';
// The Android app keeps the data in its own files: the site's localStorage holds about 5 MB, shared with
// Instagram, and a big account's snapshots outgrow it. An app build from before that has no storeGet.
const appStore = () => { const a = hostApp(); return a && typeof a.storeGet === 'function' && typeof a.storeSet === 'function' ? a : null; };
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem('fbc:' + k) || 'null'); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem('fbc:' + k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const lsRemove = (k) => { try { localStorage.removeItem('fbc:' + k); } catch (e) { /* ignore */ } };
const appSet = (app, k, v) => { try { return app.storeSet(k, JSON.stringify(v)) === true; } catch (e) { return false; } };
function storageGet(keys) {
  return new Promise((resolve) => {
    if (cs) {
      try { cs.get(keys, (r) => resolve(r || {})); return; } catch (e) { /* fall through */ }
    }
    const out = {};
    const app = appStore();
    for (const k of keys) {
      let text = '';
      if (app) { try { text = app.storeGet(k) || ''; } catch (e) { text = ''; } }
      if (text) { try { out[k] = JSON.parse(text); } catch (e) { out[k] = null; } continue; }
      out[k] = lsGet(k);
      // Data from before the app kept its own files moves there on first read, freeing the site's storage.
      if (app && out[k] != null && appSet(app, k, out[k])) lsRemove(k);
    }
    resolve(out);
  });
}
// A write that did not stick (storage full, or refused) is said in the panel, and once per page as a toast;
// otherwise checks would go on while the history silently stopped.
let saveToasted = false;
function saveFailed() {
  try {
    showError(t('saveFailed'));
    if (!saveToasted) { saveToasted = true; toast(t('saveFailed')); }
  } catch (e) { /* the panel is not built yet */ }
}
function storageSet(obj) {
  writeSeq++;
  return writeKeys(obj).then(() => tellTabs(Object.keys(obj)));
}
function writeKeys(obj) {
  return new Promise((resolve) => {
    if (cs) {
      try {
        cs.set(obj, () => { if (chrome.runtime && chrome.runtime.lastError) saveFailed(); resolve(); });
        return;
      } catch (e) { /* fall through */ }
    }
    const app = appStore();
    let ok = true;
    for (const [k, v] of Object.entries(obj)) {
      if (app) { if (appSet(app, k, v)) lsRemove(k); else ok = false; } else if (!lsSet(k, v)) ok = false;
    }
    if (!ok) saveFailed();
    resolve();
  });
}
function storageRemove(keys) {
  return new Promise((resolve) => {
    if (cs) {
      try { cs.remove(keys, () => resolve()); return; } catch (e) { /* fall through */ }
    }
    const app = appStore();
    for (const k of keys) {
      if (app && typeof app.storeRemove === 'function') { try { app.storeRemove(k); } catch (e) { /* ignore */ } }
      lsRemove(k);
    }
    resolve();
  });
}
// --- several Instagram tabs in one browser. Each tab holds the data in memory and saves whole keys, so:
// one tab at a time runs a check or an action (a Web Lock, which the browser frees when the tab closes),
// it reads the saved data again before starting, and every save is announced so the other tabs reload it.
const WORK_LOCK = 'fbc.work';
const tabs = (() => { try { return new BroadcastChannel('fbc.tabs'); } catch (e) { return null; } })();
let writeSeq = 0;   // grows with every save of this tab, so a read that a save overtook is read again
let working = false; // this tab is running a check or an action
function tellTabs(keys) { try { if (tabs) tabs.postMessage({ keys }); } catch (e) { /* the other tabs catch up before their next action */ } }
// Runs one check or action, or says why not. quiet: started by itself, so nothing is said.
async function withWork(run, quiet) {
  if (working) { if (!quiet) toast(t(state.batch ? 'batchRunning' : state.running ? 'unfollowBusy' : 'actionBusy')); return undefined; }
  working = true;
  const uid = state.uid;
  const go = async () => {
    if (HOST !== 'android') await refreshAccount(); // the app has a single page, so nothing else writes
    return state.uid === uid ? run() : undefined;
  };
  try {
    if (!(navigator.locks && typeof navigator.locks.request === 'function')) return await go();
    return await navigator.locks.request(WORK_LOCK, { ifAvailable: true }, (lock) => {
      if (lock) return go();
      if (!quiet) toast(t('otherTabBusy'));
      return undefined;
    });
  } finally { working = false; showHealth(); }
}
// Everything is stored per Instagram account, keyed by the logged-in user id.
const acctStoreKey = (uid) => 'fbc.acct.' + uid;
const doneStoreKey = (uid) => 'fbc.done.' + uid;
const histStoreKey = (uid) => 'fbc.hist.' + uid;
const whiteStoreKey = (uid) => 'fbc.white.' + uid;
const actStoreKey = (uid) => 'fbc.actions.' + uid;
const logStoreKey = (uid) => 'fbc.log.' + uid;
const pendStoreKey = (uid) => 'fbc.pending.' + uid;
const datesStoreKey = (uid) => 'fbc.dates.' + uid;
const batchStoreKey = (uid) => 'fbc.batch.' + uid; // what is left of an automatic unfollow: { us, at }
const seenStoreKey = (uid) => 'fbc.seen.' + uid;   // when the panel was last open
const BADGE_KEY = 'fbc.badge'; // the number on the toolbar icon, drawn by background.js
const accountKeys = (uid) => [batchStoreKey(uid), seenStoreKey(uid), acctStoreKey(uid), doneStoreKey(uid), histStoreKey(uid), whiteStoreKey(uid), actStoreKey(uid), logStoreKey(uid), pendStoreKey(uid), datesStoreKey(uid), COUNTS_KEY];
// Automatic check: when the last one is older than this, a few seconds after the page loads.
const AUTO = { maxAgeMs: 3 * 86400000, delayMs: 4000 };
// Update notice: GitHub's latest release, asked at most once a day.
const UPDATE = { everyMs: 86400000 };
const LOG_CAP = 500;
// Counts of other accounts, shared by every logged-in account: username -> { fw, fg, at }.
const COUNTS_KEY = 'fbc.counts';
const COUNTS = { max: 60, cap: 3000, ttlMs: 14 * 86400000 };
const HIST_CAPS = { points: 400, events: 3000 };
