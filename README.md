# Follow Back Checker

Who you follow on Instagram that doesn't follow you back, who follows you without a follow back, your mutuals, and what changed over time. It works from your own logged-in session, asks Instagram only what the website itself asks, and keeps everything on your device. No password, no server.

Not affiliated with Instagram or Meta. See [PRIVACY.md](PRIVACY.md).

## Ways to use it

| | Where | Setup |
| --- | --- | --- |
| **Android app** | Phones, Android 8+ | Install the APK from [Releases](../../releases), open it, log in to Instagram inside it. |
| **Chrome / Edge / Brave extension** | Desktop | Load the `extension/` folder unpacked (see below). |
| **Userscript** | Firefox for Android with Violentmonkey, desktop browsers with Tampermonkey | Install `dist/follow-back-checker.user.js`. |
| **Bookmarklet** | Any browser, nothing to install | Make a bookmark whose address is the content of `dist/bookmarklet.txt`, open it while on instagram.com. |
| **Export reader** | Any browser, offline | Open `web/index.html` and drop the "Download your information" zip from Instagram. |

The panel is in Arabic when the browser is, English otherwise, with a toggle in its header.

### Android app

1. Download the latest `FollowCheck-*.apk` from [Releases](../../releases) on the phone.
2. Open it. Android asks once to allow installs from this source, and Google Play Protect scans the file for a few seconds. That scan happens for every app installed outside the Play Store; it ends with **Install**.
3. Open Follow Check, log in to Instagram as usual, then tap the **Follow check** button at the bottom.

The app is a single screen with Instagram's website inside it and the checker injected into every page. On start it fetches the latest checker from this repository, so fixes arrive without a reinstall.

### Desktop extension

1. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
2. Turn on **Developer mode**, click **Load unpacked**, pick the `extension/` folder.
3. Open instagram.com and click **Follow check** at the bottom right, or the extension's toolbar icon. Drag the button to put it anywhere; Settings can hide it and leave only the toolbar icon.

#### Updating from 1.13 or older

The extension now has a fixed id, so its data stays with it whichever folder it is loaded from. Getting that id is a one-time change, and Chrome treats the result as a new extension with empty storage. **Before updating**:

1. In the old version, open Settings in the panel and tap **Back up**. If there is no such button, update to [v1.0.27](../../releases/tag/v1.0.27) in the same folder first.
2. Unpack the new version into a **new folder** and load it with **Load unpacked**. Turn the old one off, but do not remove it yet.
3. Reload instagram.com, open Settings, tap **Restore** and pick the file. Once your history is there, remove the old one.

Later updates need none of this.

## What the panel does

- **Check now** fetches your following list, then your followers, 200 per request with a 1 to 3 second pause between requests. A couple of thousand accounts take about a minute.
- Four tiles: don't follow you back, you don't follow back, follow each other, history. Usernames open the profile in a new tab. Tick a row to mark it handled.
- **History** records a point per check and an event per change (followed you, unfollowed you, you followed, you unfollowed), each dated by the check that noticed it, with a chart of followers and following over time.
- **On any profile page** a pill says whether that account follows you, answered from your last check with no request; tap it for a live answer.
- **Protected accounts**: accounts you follow on purpose (friends, brands, news) stay out of "don't follow you back". Tap Protect on a row, or paste and import lists; export them as JSON.
- **Toolbar**: search, Filters (with how many are on) and More, which holds the protected, pending and actions lists, Load counts, copy, download and the share card.
- **Filters and downloads**: profile pictures on every row, a verified tag, filters for verified/private/public accounts, and a CSV download of any list or of the history (the Android app saves it to Downloads).
- **Unfollow and Follow back, one at a time**: an Unfollow button on each row of "don't follow you back" and a Follow back button on each row of "you don't follow back". Two taps to confirm, and it pauses for two hours if Instagram refuses. Right before each action the tool asks Instagram about that one account, so a days-old list cannot cause a wrong one: if the account follows you by now, or you already stopped following it, nothing is sent and the lists are corrected instead. The lists and the history update right away.
- **Unfollow automatically**: on "don't follow you back", pick 25, 50 or 100 and the panel unfollows the first ones of the list as it is filtered and sorted, one at a time, each checked with Instagram right before like a tap. Or tap **Select accounts**, tick the ones you want (a search or a filter keeps your ticks), and unfollow just those. Protected accounts are skipped. A Stop button ends it, and it stops by itself when Instagram objects, at the daily limit, or after three failures in a row. Keep the page or the app open while it runs; if it closes or stops early, the panel offers for a week to continue with the accounts left, and never does so by itself.
- **Speed** (Settings), for every unfollow and follow back: **Safe** (default) is 20 to 40 seconds apart at random, at most 30 an hour and 100 a day; **Medium** is 8 to 15 seconds, 60 an hour and 150 a day; **Fast** is 3 to 5 seconds, up to 200 a day. Instagram counts actions per hour and per day, not how regular they are, so random gaps alone do not prevent an Action Block, and the faster speeds risk one.
- **Who unfollowed you**: accounts that followed you and later left carry a dated chip wherever they appear, including "you don't follow back" ("unfollowed you on …, back now") and the profile pill, with a filter for only them.
- **Followed again**: an account you unfollowed and later followed again carries a chip with the date, the tile counts them, and the profile pill says so, so nobody goes around that loop a third time unnoticed.
- **Deactivated accounts**: an account that disappears from both of your lists at the same check (it deactivated, was deleted, or blocked you) is recorded as gone, not as "unfollowed you" plus "you unfollowed". When it shows up in both lists again it is recorded as back, with a dated chip. Histories recorded before this are folded the same way on the next load.
- **Changed usernames**: accounts are matched by their Instagram id, so one that changes its username is recorded as renamed, and its protection, ticks, dates and history follow it.
- **Incomplete lists**: when Instagram returns fewer accounts than it counts, the check asks about the missing ones directly, up to 30 per check. The ones it could not confirm stay as they were until the next check instead of being recorded as unfollows.
- **Pending requests**: follow requests you sent to private accounts that were never accepted. Instagram's site no longer lists them, so the panel keeps the ones sent from here and lets you import Instagram's "Download your information" export: the zip as downloaded, or its `pending_follow_requests` file. The zip's recently unfollowed profiles go into the history too. Each row has a live "Still pending?" check and a Cancel request button under the same limits as Unfollow.
- **Counts and odds**: a Load counts button fetches followers and following for the accounts shown, one paced request each, at most 60 per tap, cached for two weeks. Each row then shows `3.5K · 95`, marked when the account is unlikely to follow back (a big account following ten times fewer than follow it, or following nobody) or likely (close to even), and the list can be sorted by most followers or least likely to follow back.
- **Actions log**: every unfollow, follow back, request and cancelled request made from the panel, with the date and an Undo button that performs the opposite under the same limits. CSV download.
- **Following since**: every row says since when you follow the account (or since when it follows you) and for how many days, with a sort by longest wait without a follow back. An account followed after your first check gets the date of the check that noticed it; the rest show "since before" the first check. For exact dates, import Instagram's "Download your information" export from Settings (the gear in the header): the zip itself, or `following.json` / `followers_1.json` from it. The zip is read in the browser, only the two list files are opened, and nothing is uploaded anywhere.
- **Toolbar badge** (extension): the icon shows how many accounts unfollowed you since you last opened the panel, as of the last check. Turn on the automatic check in Settings to keep it current.
- **Backup and restore** (Settings): one JSON file with everything kept for the logged-in account, plus the language, speed and automatic check settings. It restores in the extension, the app or the userscript, only into the same Instagram account, and never lowers the count of recent actions. The file is not encrypted; keep it somewhere private.
- **Several tabs**: one tab at a time runs a check or an action, and the others pick up what it saved.
- **Checks by itself**: with the setting on (on by default in the Android app, off in the extension), the panel starts a check when it loads on a logged-in page and the last check is older than three days, paced like a manual one, once per page load and never during a pause Instagram asked for. The button at the bottom shows the result until you open the panel.
- **Reminder** (Android app): a notification after a week without a check, at most once a week. Tapping it opens the app, which then checks by itself. The switch in Settings turns it off.
- **When Instagram changes something**: an answer without the shape this version reads stops the check instead of being taken for an empty list, so the saved lists and history stay as they were. A notice names what is not working and looks for an update. Settings has a read-only test, and a report to copy or open as a GitHub issue: you see all of it first, it holds no usernames, ids, counts or tokens, and nothing is sent by itself.
- **Update notice**: once a day, and when a request newly stops working, the panel asks GitHub for the latest release and shows a banner with a download button when it is newer than what is running: the APK in the app, the extension zip in the browser. Nothing else is sent.
- Several Instagram accounts in one browser are kept apart; the panel follows whoever is logged in.

## Keep it safe

These are Instagram's internal web endpoints, not an official API. The tool paces itself and backs off when Instagram says "slow down". The only actions it ever performs on your account are the unfollow, follow back, request cancel or undo you ask for, by tapping the button on one row or by starting an automatic unfollow and confirming it: one account at a time at the speed chosen in Settings (Safe by default: 20 to 40 seconds apart, at most 30 actions per hour and 100 per day), checked with Instagram right before and verified afterwards, and paused for two hours if Instagram objects. No likes, no messages. Run a check every few days, not every hour.

## Development

```sh
npm test        # unit tests for the pure logic, the translations and the bundle
npm ci && npx playwright install chromium   # once, for the next line
npm run test:e2e   # the panel in Chromium, against a mocked instagram.com
npm run build   # dist/checker.js, dist/follow-back-checker.user.js, dist/bookmarklet.txt, android assets, web/index.html
```

Layout:

- `src/panel/` is the panel, one file per area (`03-requests.js`, `05-build.js`, `13-actions.js`, ...). The files share one scope, so any of them can call the others. The build joins them in the order of their numbers into `extension/content.js`; edit them there, not in the joined file.
- `extension/` holds the rest of the sources: `core.js` (pure logic), `i18n.js` (strings), `styles.js` (CSS), `background.js`, `manifest.json`. It loads unpacked as it is.
- `scripts/build.js` joins the panel, then concatenates the sources into one file for the other hosts. Built files are committed; CI fails if they are stale.
- `android/` is the app (Kotlin, one activity with a WebView). CI builds it; a `v*` tag builds a signed release and attaches the APK.
- `web/index.html` is the offline export reader. The build copies `core.js` into it between its `core:begin` / `core:end` markers, so it reads the export exactly like the panel and needs nothing from the network.
- `tests/` run with Node's built-in test runner and need nothing installed.
- `e2e/` loads the real extension (and the built bundle, as the userscript and the app run it) in Chromium. `harness.js` answers every request in place of Instagram, so no account is involved, and a request that leaves the mock fails the test. CI runs both on every push.

If Instagram changes its site, the endpoints and headers are in the `API` constant in `src/panel/01-setup.js`.

### Releasing

```sh
npm run build && git commit -am "release: 1.x.y" && git tag v1.x.y && git push && git push --tags
```

The release workflow signs the APK with the keystore kept in the repository secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
