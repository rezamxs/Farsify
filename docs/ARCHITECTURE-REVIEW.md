# Architecture review — November 2026

Branch: `improve/architecture-2026-11`. Method: Matt Pocock's engineering skills
(`improve-codebase-architecture`, `codebase-design`, `tdd`, `code-review`). Vocabulary below
follows `codebase-design`: **module**, **interface**, **depth**, **seam**, **adapter**,
**leverage**, **locality**.

Scope: the whole extension is ~600 lines, and the recent history (`a5e7e83`, `ddd1f22`, `8a2a63d`)
is concentrated in `background.js` and `content.js`, so those were the hot spots examined first.

## Summary of what changed in this branch

| # | Change | Files | Tested |
|---|--------|-------|--------|
| 1 | **Translator module** extracted from `background.js` behind one interface, `createTranslator({ fetch, storage }).translateBatch(texts)`. **Bug fix:** text longer than 480 characters (MyMemory) or 4,800 characters (Google) was silently cut off and the partial translation replaced the whole paragraph (and was cached). Long text is now split at sentence/space boundaries and translated in full, or left untranslated (`null`) if any piece fails. | `translator.js` (new), `background.js`, `tests/translator.test.js` (new) | 9 tests; 2 were red before the fix |
| 2 | **TabSession module** extracted from `background.js`: per-tab on/off state and "make sure the content script is running", which was duplicated between the popup toggle path and the after-navigation path. **Bug fix (popup):** after a cross-site navigation the tab stays marked "on" but `activeTab` access is gone, so the page stayed untranslated while the popup showed the toggle as on. Opening the popup grants `activeTab` again for that tab, so the popup now re-applies the translation right away. | `tab-session.js` (new), `background.js`, `popup.js`, `tests/tab-session.test.js` (new) | 8 tests (characterisation of the extracted behaviour; the popup wiring itself needs a manual check) |
| 3 | **Unit tests in CI + package check in the build.** CI runs `node --test tests/*.test.js` (Node built-in runner, no dependencies added). `build.py` now fails if a file the manifest or `importScripts` refers to is missing from a package, and the Firefox manifest lists all three background scripts. Also merged two duplicate CSS rule blocks in `font.js` (same selector, same declarations — no visual change). | `.github/workflows/ci.yml`, `build.py`, `font.js` | CI |

**No permission changes.** `manifest.json` is untouched: permissions remain `storage`, `activeTab`,
`scripting`, and host permissions remain the two translation APIs.

**Behaviour changes, deliberate:**
- Text of 481–4,800 characters now goes to Google first (source language auto-detected) instead of
  being truncated to 480 characters and sent to MyMemory (`en|fa`). If Google fails, it falls back to
  MyMemory in ≤480-character pieces. Text ≤480 characters follows the old path exactly.
- Opening the popup on a web page where translation is "on" re-runs the translation. Re-running
  is harmless: the content script skips text it has already translated.

## Ranked candidates

Ranking weighs value (bugs prevented, locality, test leverage) against risk.

### 1. Translator module (deepen the provider chain + cache) — **Strong — DONE**
- **Files:** `background.js` (was: `myMemory`, `google`, cache helpers, `translateOne`, `translateBatch` as loose globals bound to `chrome.*`).
- **Problem:** seven small functions with no interface of their own; untestable without a browser; the length limits were applied by silently slicing, so long paragraphs lost their tail.
- **Solution:** one deep module with a one-method interface; `fetch` and `storage` are passed in (two adapters each: browser and test fakes, so the seam is real).
- **Benefit:** locality for every translation/caching rule; tests cover fallback, cache, LRU eviction, persistence across restarts, ordering under concurrency, and long text.

### 2. TabSession module (one place for tab state + injection) — **Strong — DONE**
- **Files:** `background.js` (was: the `tab_${id}` key built in 4 places; inject-then-message duplicated in `enableInTab` and `onUpdated`), `popup.js`.
- **Problem:** shotgun surgery for any change to how a tab is turned on; the `activeTab`-after-navigation bug was invisible because the failure was swallowed with no way back except toggling off and on.
- **Solution:** `getState / setOn / onNavigated / forget` behind one interface, with chrome.tabs / chrome.scripting / chrome.storage.session as adapters. Popup re-applies on open.
- **Benefit:** the navigation rules (same-site re-apply, cross-site loss of access, non-web pages) are now executable specs in `tests/tab-session.test.js`.

### 3. Tests in CI + build package check — **Strong — DONE**
- CI only ran `node --check`; nothing exercised behaviour. Splitting `background.js` into three files also created a new failure mode (a file missing from a ZIP), now caught by `build.py`.

### 4. Content-script translation cycle (`content.js`) — **Worth exploring — TESTS DONE in follow-up PR (see below)**
- **Files:** `content.js` (collect text nodes → batch → send → apply/restore, plus the MutationObserver loop and the `generation` counter).
- **Problem:** the most complex logic in the extension and completely untested; batching, stale-response handling and restore all live in one closure that talks to `chrome.runtime` and `document` directly.
- **Why later:** testing it properly needs a DOM (jsdom or a browser runner), i.e. a dev dependency and more CI setup; the refactor touches the code with the most recent behavioural fixes, so it deserves its own PR. Suggested seam: `createPageTranslator({ root, translateBatch })` with `on() / off()`.

### 5. Firefox 115–126: host permissions not granted at install — **Worth exploring — DONE in follow-up PR (popup asks; needs manual check on Firefox)**
- In Firefox MV3, `host_permissions` were optional and not granted at install until Firefox 127; on 115–126 the user has to grant them in `about:addons` → Permissions. Without them the background `fetch` to the translation APIs may be blocked by CORS and every translation fails ("خطا در ترجمه").
- **Why later:** behaviour on Firefox has never been tested; the fix (requesting the host permissions from the popup with `permissions.request`, or raising `strict_min_version` to 127) changes the permission flow or the support matrix, which the owner should decide.

### 6. Fonts loaded from jsDelivr — **Worth exploring — DONE in follow-up PR**
- **Files:** `font.js`, `popup.html`. Pages with a strict `font-src` CSP block the font (falls back to Tahoma), and every translated page makes a third-party request to the CDN.
- **Why later:** bundling Vazirmatn needs `web_accessible_resources` (a manifest change) and adds ~100 KB; worth doing deliberately, with a stated manifest change.

### 7. Persisted cache can exceed `storage.local` quota / lose LRU order — **Speculative — DONE in follow-up PR**
- 2,000 entries of up to several KB each can pass the 10 MB `storage.local` quota, in which case the save fails silently and nothing persists. Saving with `Object.fromEntries` also re-orders integer-like keys (e.g. `"2024"`) to the front, so they are evicted first after a restart.
- **Why later:** rare in practice; the fix changes the stored format (needs a migration). Now easy to test inside the Translator module.

### 8. Release workflow does not check tag ↔ manifest version — **Speculative — DONE in follow-up PR**
- `release.yml` publishes whatever `manifest.json` says; a tag `v1.3.0` on a commit still at `1.2.0` would publish `*-v1.2.0.zip`. A one-line check would prevent it. Left out because this PR must not touch release/tagging.

### 9. AMO submission metadata — **Speculative — LEFT FOR LATER**
- New Firefox add-on submissions now expect `browser_specific_settings.gecko.data_collection_permissions`. Only matters if the extension is published on addons.mozilla.org.

## Follow-up (branch `improve/followups-2026-11`, stacked on this one)

| # | Change | Files | Tested |
|---|--------|-------|--------|
| 4 | Characterisation tests for the content script, run **unmodified** in jsdom (dev dependency only; not shipped). No change to `content.js`. One quirk is pinned rather than fixed: a node skipped because the page changed it mid-flight still counts toward `total`, so if every node was skipped the run reports `ok:false`. | `tests/content.test.js`, `package.json`, `package-lock.json`, `.github/workflows/ci.yml` | 26 tests |
| 5 | Popup checks `permissions.contains` for the manifest's two `host_permissions` and, if missing, calls `permissions.request` synchronously from the switch's click (Firefox only shows the prompt while handling user input). Denied → switch back off + short message. `strict_min_version` stays 115. No new permissions. | `host-access.js` (new), `popup.js`, `popup.html`, `build.py` | 11 module tests + 9 popup wiring tests |
| 6 | Vazirmatn Regular (400) and Bold (700) woff2 v33.003 bundled under `fonts/` with `OFL.txt`; `font.js` uses `chrome.runtime.getURL`, the popup a relative URL. **Manifest change:** `web_accessible_resources` for the two woff2 files on `http://*/*`, `https://*/*`. | `fonts/*`, `font.js`, `popup.html`, `manifest.json`, `build.py`, `README.md` | 3 tests |
| 7 | Cache persisted as `[[text, translation], …]` oldest-first (LRU order survives restarts, number-like keys included); capped at 2,000 entries **and** 4 MB (UTF-8 bytes); an entry bigger than the cap is not cached; old `{text: translation}` format is read and rewritten on next save; corrupt data ignored. | `translator.js`, `tests/translator.test.js` | 10 new tests |
| 8 | Release fails unless the pushed tag equals `v` + `manifest.json` version. | `.github/workflows/release.yml` | checked by hand |

## External review follow-up (December 2026, branch `improve/followups-2026-11`)

An external reviewer reported eight problems; each was verified in the code before fixing, and
every fix landed in its own commit with a test that fails without it. Line numbers refer to
`b940f75` (the branch head before these fixes).

| # | Where (at `b940f75`) | Problem | Fix | Commit |
|---|---|---|---|---|
| R1 | `tab-session.js:42` | "on" stored before inject + translate and never cleared, so a restricted page, failed injection or all-services-down left the tab "on". | Flag removed when the result is not `ok:true` (unless a newer on/off started). | `926cf2d` |
| R2 | `translator.js:60-61, 70-71` | `res.json()` without `res.ok` (429/403/5xx bodies parsed as translations); no timeout. | `getJson()`: `AbortController` + 12 s timer over fetch **and** body, non-2xx rejected with a code. | `6cbce16` |
| R3 | `popup.js:31` | Only "خطا در ترجمه". | Codes (`PAGE_ACCESS_DENIED`, `OFFLINE`, `RATE_LIMITED`, `TIMEOUT`, `NETWORK_ERROR`, `SERVICE_ERROR`, `BAD_RESPONSE`, `NO_RESPONSE`, `EXTENSION_ERROR`) from translator → background → content → tab-session → popup; Persian message per code; partial-success count. | `c22b04e` |
| R4 | `content.js:91` (+ test `tests/content.test.js:95`) | `" " + t + " "` replaced the node's whitespace: NBSP/newlines lost, spaces added at inline boundaries. The test locked this in. | Original leading/trailing whitespace kept exactly; test corrected to the right expectation. | `46009dd` |
| R5 | `font.js:7, 33` | `<style>` appended to the page; can be blocked by a strict CSP `style-src` (notably Firefox). | `page-style.js` + `scripting.insertCSS({ css })` from the background (Chrome + Firefox MV3, no new permission). `font.js` removed. Remaining: CSP `font-src` can still block the font file (falls back to Tahoma, still RTL). | `4cf2cba` |
| R6 | `background.js:32` | Any `TRANSLATE_BATCH` accepted: no sender/tab, type, count or size check; every message type kept the channel open. | `messages.js`: sender is this extension in a tab; 1–12 non-empty strings, ≤ 20,000 each, ≤ 24,000 total, else `INVALID_REQUEST`; `GET/SET_STATE` only from the popup; unknown → `false`. Content skips nodes > 20,000 chars so its batches always fit. | `f894efa` |
| R7 | `translator.js:173` | No in-flight dedup: identical concurrent texts fetched several times. | `Map<text, Promise>` shared by concurrent callers, dropped on settle. | `3929a7a` |
| R8 | `build.py:44` | README copied into each ZIP. | ZIPs hold only runtime files + fonts and their OFL licence; `tests/build.test.js` asserts the exact allowlist; `release.yml` runs the tests before publishing. | `e936593` |

Found in the follow-up's own review:

| # | Where (at `b940f75`) | Problem | Fix | Commit |
|---|---|---|---|---|
| O1 | `content.js:83-86` | A node skipped because the page changed it mid-flight counted toward `total`; if all were skipped the run reported `ok:false` (and with R1 would switch the tab off). Previously pinned by a characterisation test. | Skipped nodes are not counted. | `6884627` |
| O2 | `content.js:90` | Original text recorded only on the first translation; after the page rewrote a translated node and it was re-translated, turning off restored the stale first text. | Original recorded on every translation. | `7866880` |
| O3 | `content.js:20` | `originalTexts` was a strong `Map`: every node the page removed (feeds, SPAs, YouTube) stayed in memory while translation was on. | `WeakMap`; restore walks `[fa-trans-applied]` elements. | `bdab6d2` |
| O4 | `content.js:138` | A node the page rewrites continuously (clock, "N seconds ago") was re-sent every ~600 ms, draining the free quota. Not an infinite loop: our own writes are ignored. | At most 8 translations per node per "on" session. | `06e34c5` |

Checked in that review and not a problem: no `innerHTML`, `eval`, `insertAdjacentHTML` or
`new Function` anywhere; translations are written with `nodeValue` only, the popup with
`textContent`. The MutationObserver ignores its own writes (`isAlreadyTranslated`) and is
disconnected before restoring, so restoring does not trigger it. Turning off restores every node
that still shows our translation and removes all markers.

Remaining limitations: CSP `font-src` can block the bundled font (RTL still applies); text in
iframes and shadow DOM is not translated; translated nodes moved by the page under a parent that
was never marked are not restored on turn-off; the web-accessible fonts let a site detect that
Farsify is installed (Chrome's `use_dynamic_url` could reduce this; not changed here); Firefox
115–126 needs the host-permission prompt; both translation services are free endpoints with quotas.

## Checked and not an issue
- **Stale `deno.yml` on `main`:** not present. It was added in `cccb806` and removed in `2261eef`; `main` has only `ci.yml` and `release.yml`.
- **`<all_urls>` removal:** confirmed removed; translation still works on the current tab through `activeTab` + `scripting`. The cross-site navigation gap is handled by candidate 2 (re-apply when the popup is opened).

## Evidence
```
# before the fix (translator extracted unchanged from background.js)
ok 1..7   (provider chain, cache, LRU, persistence, ordering)
not ok 8 - translates the whole of a text longer than MyMemory's 480-char limit
not ok 9 - translates the whole of a text longer than Google's 4800-char limit
# pass 7  # fail 2

# after
# tests 17  # pass 17  # fail 0   (9 translator + 8 tab-session)
```
