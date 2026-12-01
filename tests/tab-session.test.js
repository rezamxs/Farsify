// Tests for the TabSession module (tab-session.js): per-tab on/off state and
// getting the content script running in a tab. Driven through its interface with a
// fake chrome adapter: createTabSession({ tabs, scripting, session }).
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTabSession } = require("../tab-session.js");

// Fake browser: each tab has a URL, whether we hold access to it, and whether
// the content script is currently loaded in the page.
function fakeBrowser({ translateResult = { ok: true, total: 3, translated: 3, failed: 0 } } = {}) {
  const tabsState = new Map();
  const store = {};
  const log = [];
  const tabs = {
    async sendMessage(tabId, msg) {
      const t = tabsState.get(tabId);
      log.push(["send", tabId, msg.type]);
      if (!t || !t.scriptLoaded) throw new Error("Could not establish connection. Receiving end does not exist.");
      if (msg.type === "TRANSLATE_ON") {
        const r = typeof translateResult === "function" ? await translateResult() : translateResult;
        t.translated = !!(r && r.ok);
        return r;
      }
      if (msg.type === "TRANSLATE_OFF") { t.translated = false; return { ok: true }; }
    }
  };
  const scripting = {
    async insertCSS({ target, css }) {
      const t = tabsState.get(target.tabId);
      log.push(["css", target.tabId, css]);
      if (!t || !t.access) throw new Error("Cannot access contents of the page. Extension manifest must request permission to access the respective host.");
    },
    async executeScript({ target, files }) {
      const t = tabsState.get(target.tabId);
      log.push(["inject", target.tabId, files.join(",")]);
      if (!t || !t.access) throw new Error("Cannot access contents of the page. Extension manifest must request permission to access the respective host.");
      t.scriptLoaded = true;
    }
  };
  const session = {
    async get(key) { return key in store ? { [key]: store[key] } : {}; },
    async set(obj) { Object.assign(store, obj); },
    async remove(key) { delete store[key]; }
  };
  return {
    tabs, scripting, session, log, store,
    open(tabId, url, { access = true } = {}) { tabsState.set(tabId, { url, access, scriptLoaded: false, translated: false }); },
    // a navigation unloads the content script; activeTab access survives same-origin only
    navigate(tabId, url) {
      const t = tabsState.get(tabId);
      const sameOrigin = new URL(t.url).origin === new URL(url).origin;
      Object.assign(t, { url, scriptLoaded: false, translated: false, access: t.access && sameOrigin });
    },
    grantActiveTab(tabId) { tabsState.get(tabId).access = true; }, // user clicked the toolbar icon
    tab(tabId) { return tabsState.get(tabId); }
  };
}

test("turning a tab on injects the scripts and reports the content script's result", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  const res = await s.setOn(1, true);
  assert.deepEqual(res, { ok: true, total: 3, translated: 3, failed: 0 });
  assert.equal(b.tab(1).translated, true);
  assert.deepEqual(await s.getState(1), { on: true });
});

test("injection inserts the page stylesheet with insertCSS, then the content script", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession({ ...b, css: "/* farsify */" });
  await s.setOn(1, true);
  assert.deepEqual(b.log.filter(l => l[0] !== "send"), [["css", 1, "/* farsify */"], ["inject", 1, "content.js"]]);
});

test("the stylesheet is inserted once per page, not again when turning on a second time", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession({ ...b, css: "x{}" });
  await s.setOn(1, true);
  await s.setOn(1, false);
  await s.setOn(1, true);
  assert.equal(b.log.filter(l => l[0] === "css").length, 1);
  b.navigate(1, "https://example.com/b"); // a new document loses it
  await s.onNavigated(1, "https://example.com/b");
  assert.equal(b.log.filter(l => l[0] === "css").length, 2);
});

test("turning a tab on when the content script is already loaded does not inject again", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  await s.setOn(1, true);
  b.log.length = 0;
  await s.setOn(1, true);
  assert.deepEqual(b.log.filter(l => l[0] === "inject"), []);
});

test("turning a tab off restores the page and forgets the state", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  await s.setOn(1, true);
  assert.deepEqual(await s.setOn(1, false), { ok: true });
  assert.equal(b.tab(1).translated, false);
  assert.deepEqual(await s.getState(1), { on: false });
});

test("a failure to reach the page is reported, not thrown", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a", { access: false });
  const s = createTabSession(b);
  const res = await s.setOn(1, true);
  assert.equal(res.ok, false);
  assert.equal(res.code, "PAGE_ACCESS_DENIED");
  assert.match(res.error, /Cannot access/);
});

test("a content script that cannot be reached after injection is reported as NO_RESPONSE", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  b.scripting.executeScript = async () => {}; // injected, but the page never answers
  const s = createTabSession(b);
  const res = await s.setOn(1, true);
  assert.equal(res.ok, false);
  assert.equal(res.code, "NO_RESPONSE");
});

test("a tab whose page cannot be reached is not left marked on", async () => {
  const b = fakeBrowser(); b.open(1, "https://chrome.google.com/webstore", { access: false });
  const s = createTabSession(b);
  assert.equal((await s.setOn(1, true)).ok, false);
  assert.deepEqual(await s.getState(1), { on: false });
  assert.deepEqual(b.store, {});
});

test("a tab where every translation failed is not left marked on", async () => {
  const b = fakeBrowser({ translateResult: { ok: false, total: 2, translated: 0, failed: 2 } });
  b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  assert.equal((await s.setOn(1, true)).ok, false);
  assert.deepEqual(await s.getState(1), { on: false });
});

test("a tab whose content script gives no answer is not left marked on", async () => {
  const b = fakeBrowser({ translateResult: () => undefined }); b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  assert.deepEqual(await s.setOn(1, true), { ok: false, code: "NO_RESPONSE", error: "no response" });
  assert.deepEqual(await s.getState(1), { on: false });
});

test("a failed attempt does not clear the state of a newer attempt that started meanwhile", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  let n = 0;
  const b = fakeBrowser({
    translateResult: async () => (++n === 1 ? gate.then(() => ({ ok: false, total: 1, translated: 0, failed: 1 }))
      : { ok: true, total: 1, translated: 1, failed: 0 })
  });
  b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  const first = s.setOn(1, true);
  await new Promise(r => setImmediate(r));
  assert.equal((await s.setOn(1, true)).ok, true);
  release();
  assert.equal((await first).ok, false);
  assert.deepEqual(await s.getState(1), { on: true });
});

test("re-applies translation after a same-site navigation", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  await s.setOn(1, true);
  b.navigate(1, "https://example.com/b");
  await s.onNavigated(1, "https://example.com/b");
  assert.equal(b.tab(1).translated, true);
});

test("does nothing after navigation when the tab is off, or on a non-web page", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a"); b.open(2, "https://example.com/a");
  const s = createTabSession(b);
  await s.onNavigated(1, "https://example.com/b");
  await s.setOn(2, true); b.log.length = 0;
  b.navigate(2, "https://example.com/x");
  await s.onNavigated(2, "chrome://newtab/");
  assert.deepEqual(b.log, []);
});

test("after a cross-site navigation loses access, the tab stays marked on and re-applies once the user grants access", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  await s.setOn(1, true);
  b.navigate(1, "https://other.org/");
  await s.onNavigated(1, "https://other.org/"); // must not throw
  assert.equal(b.tab(1).translated, false);
  assert.deepEqual(await s.getState(1), { on: true });
  b.grantActiveTab(1); // user opens the popup
  const res = await s.setOn(1, true);
  assert.equal(res.ok, true);
  assert.equal(b.tab(1).translated, true);
});

test("closing a tab forgets its state", async () => {
  const b = fakeBrowser(); b.open(1, "https://example.com/a");
  const s = createTabSession(b);
  await s.setOn(1, true);
  await s.forget(1);
  assert.deepEqual(await s.getState(1), { on: false });
});
