// Tests for the content script (content.js), driven only through the messages it answers
// (TRANSLATE_ON / TRANSLATE_OFF) and the DOM it changes. content.js runs unmodified inside a
// jsdom window; chrome.runtime and the window's timers are replaced by fakes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const CONTENT_SRC = fs.readFileSync(path.join(__dirname, "..", "content.js"), "utf8");

// ---- harness ----------------------------------------------------------------
// `translate(texts)` stands in for the background page: it returns (or resolves to) the
// translations array for one TRANSLATE_BATCH message, or undefined for no answer.
function loadPage(bodyHtml, { translate = (texts) => texts.map(t => "FA(" + t + ")") } = {}) {
  const dom = new JSDOM(`<!DOCTYPE html><html><head></head><body>${bodyHtml}</body></html>`, {
    runScripts: "outside-only"
  });
  const w = dom.window;

  // controllable timers (the MutationObserver debounce)
  let nextId = 1;
  const timers = new Map();
  w.setTimeout = (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; };
  w.clearTimeout = (id) => { timers.delete(id); };
  function runTimers() {
    const due = [...timers.entries()];
    timers.clear();
    due.forEach(([, t]) => t.fn());
    return due.length;
  }

  const batches = [];
  const listeners = [];
  w.chrome = {
    runtime: {
      sendMessage(msg) {
        assert.equal(msg.type, "TRANSLATE_BATCH");
        batches.push([...msg.texts]); // copy out of the jsdom realm
        // the background answers { translations }; undefined stands for no answer at all
        // translate() may return the translations array or a full { translations, error } answer
        return Promise.resolve().then(() => translate(msg.texts))
          .then((t) => (t === undefined ? undefined : Array.isArray(t) ? { translations: t } : t));
      },
      onMessage: { addListener: (fn) => listeners.push(fn) }
    }
  };

  w.eval(CONTENT_SRC);

  function send(msg) {
    return new Promise((resolve) => {
      // messages are structured-cloned between extension contexts; JSON copies the
      // answer out of the jsdom realm the same way
      const reply = (r) => resolve(r === undefined ? r : JSON.parse(JSON.stringify(r)));
      for (const l of listeners) l(msg, {}, reply);
    });
  }

  return {
    window: w,
    document: w.document,
    batches,
    listeners,
    timers,
    runTimers,
    on: () => send({ type: "TRANSLATE_ON" }),
    off: () => send({ type: "TRANSLATE_OFF" }),
    inject: () => w.eval(CONTENT_SRC),
    $: (sel) => w.document.querySelector(sel)
  };
}

// lets queued promise callbacks and MutationObserver records run
const settle = () => new Promise((r) => setTimeout(r, 0));

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

// ---- turning translation on ---------------------------------------------------
test("translates Latin text nodes and reports the counts", async () => {
  const page = loadPage(`<p id="a">Hello world</p><div><span id="b">Good morning</span></div>`);
  const res = await page.on();
  assert.deepEqual(res, { ok: true, total: 2, translated: 2, failed: 0 });
  assert.equal(page.$("#a").textContent, "FA(Hello world)");
  assert.equal(page.$("#b").textContent, "FA(Good morning)");
  assert.equal(page.document.documentElement.getAttribute("fa-trans"), "on");
  assert.ok(page.$("#a").hasAttribute("fa-trans-applied"));
  assert.ok(page.$("#b").hasAttribute("fa-trans-applied"));
  assert.deepEqual(page.batches, [["Hello world", "Good morning"]]);
});

// Corrected expectation: this test used to lock in "FA(Hello)" (the whitespace replaced by one
// space on each side), which glued or split words next to inline elements and dropped NBSPs.
test("sends trimmed text and keeps the node's own leading and trailing whitespace exactly", async () => {
  const page = loadPage(`<p id="a">\n   Hello   \n</p>`);
  await page.on();
  assert.deepEqual(page.batches, [["Hello"]]);
  assert.equal(page.$("#a").textContent, "\n   FA(Hello)   \n");
});

test("does not add spaces where the original had none (inline boundaries)", async () => {
  const page = loadPage(`<p id="p">Click <a id="l">here</a>, then <b>go</b>!</p>`);
  await page.on();
  // text nodes: "Click ", "here", ", then ", "go"  ("!" has no Latin letters)
  assert.equal(page.$("#p").innerHTML,
    `FA(Click) <a id="l" fa-trans-applied="">FA(here)</a>FA(, then) <b fa-trans-applied="">FA(go)</b>!`);
});

test("keeps non-breaking spaces around the text", async () => {
  const page = loadPage(`<p id="a">\u00a0Hello\u00a0</p>`);
  await page.on();
  assert.equal(page.$("#a").firstChild.nodeValue, "\u00a0FA(Hello)\u00a0");
});

test("whitespace the translation service adds around its answer is dropped", async () => {
  const page = loadPage(`<p id="a">Hello</p>`, { translate: (texts) => texts.map(t => "  FA(" + t + ") \n") });
  await page.on();
  assert.equal(page.$("#a").textContent, "FA(Hello)");
});

test("an answer that is only whitespace counts as a failure", async () => {
  const page = loadPage(`<p id="a">Hello</p>`, { translate: (texts) => texts.map(() => "   ") });
  const res = await page.on();
  assert.equal(page.$("#a").textContent, "Hello");
  assert.equal(res.failed, 1);
});

test("turning off after a whitespace-preserving translation restores the exact original", async () => {
  const html = `<p id="p">\n  Click <a>here</a>,\u00a0then <b>go</b>!  </p>`;
  const page = loadPage(html);
  const before = page.$("#p").innerHTML;
  await page.on();
  await page.off();
  assert.equal(page.$("#p").innerHTML, before);
});

test("skips code, form fields, scripts, icon fonts and opted-out elements", async () => {
  const page = loadPage(`
    <p id="keep">Translate me</p>
    <script>var notText = "x";</script>
    <style>.a { color: red }</style>
    <code>someFunction()</code>
    <pre>preformatted text</pre>
    <textarea>typed text</textarea>
    <div contenteditable="true">editable text</div>
    <div translate="no"><span>brand name</span></div>
    <div class="notranslate">Not this</div>
    <i class="material-icons">home</i>
    <span class="material-symbols-outlined">search</span>
    <p>سلام دنیا</p>
    <p>12345 — 67%</p>
  `);
  const res = await page.on();
  assert.deepEqual(page.batches, [["Translate me"]]);
  assert.deepEqual(res, { ok: true, total: 1, translated: 1, failed: 0 });
  assert.equal(page.$("code").textContent, "someFunction()");
  assert.equal(page.$(".material-icons").textContent, "home");
});

test("translates Latin text with accents (Latin-1 / Latin Extended)", async () => {
  const page = loadPage(`<p>Ça été</p>`);
  await page.on();
  assert.deepEqual(page.batches, [["Ça été"]]);
});

test("a page with nothing to translate reports success with zero counts", async () => {
  const page = loadPage(`<p>سلام</p>`);
  assert.deepEqual(await page.on(), { ok: true, total: 0, translated: 0, failed: 0 });
  assert.deepEqual(page.batches, []);
});

test("sends at most 12 text nodes per batch", async () => {
  const html = Array.from({ length: 30 }, (_, i) => `<p>Item ${i}</p>`).join("");
  const page = loadPage(html);
  const res = await page.on();
  assert.deepEqual(page.batches.map(b => b.length), [12, 12, 6]);
  assert.equal(res.translated, 30);
});

test("closes a batch once it reaches 1200 characters", async () => {
  const long = "word ".repeat(100).trim(); // 499 chars
  const html = Array.from({ length: 5 }, (_, i) => `<p>${long} ${i}</p>`).join("");
  const page = loadPage(html);
  await page.on();
  // 3 × ~501 chars ≥ 1200 → first batch has 3 nodes, the rest go in the next one
  assert.deepEqual(page.batches.map(b => b.length), [3, 2]);
});

test("counts texts the background could not translate and leaves them unchanged", async () => {
  const page = loadPage(`<p id="a">One</p><p id="b">Two</p>`, {
    translate: (texts) => texts.map(t => (t === "One" ? null : "FA(" + t + ")"))
  });
  const res = await page.on();
  assert.deepEqual(res, { ok: true, total: 2, translated: 1, failed: 1, code: "TRANSLATION_FAILED" });
  assert.equal(page.$("#a").textContent, "One");
  assert.ok(!page.$("#a").hasAttribute("fa-trans-applied"));
  assert.equal(page.$("#b").textContent, "FA(Two)");
});

test("reports failure when there was text but none of it was translated", async () => {
  const page = loadPage(`<p>One</p><p>Two</p>`, { translate: (texts) => texts.map(() => null) });
  assert.deepEqual(await page.on(), { ok: false, total: 2, translated: 0, failed: 2, code: "TRANSLATION_FAILED" });
});

test("reports failure with the error message when the background cannot be reached", async () => {
  const page = loadPage(`<p>One</p>`, { translate: () => { throw new Error("Receiving end does not exist"); } });
  const errors = [];
  page.window.console.error = (e) => errors.push(e);
  const res = await page.on();
  assert.deepEqual(res, { ok: false, code: "EXTENSION_ERROR", error: "Receiving end does not exist" });
  assert.equal(errors.length, 1);
});

test("passes the background's error code on to the popup", async () => {
  const page = loadPage(`<p>One</p><p>Two</p>`, {
    translate: (texts) => ({ translations: texts.map(() => null), error: "RATE_LIMITED" })
  });
  assert.deepEqual(await page.on(), { ok: false, total: 2, translated: 0, failed: 2, code: "RATE_LIMITED" });
});

test("a partly translated page is ok but still says why the rest failed", async () => {
  const page = loadPage(`<p>One</p><p>Two</p>`, {
    translate: (texts) => ({ translations: texts.map(t => (t === "One" ? "FA" : null)), error: "TIMEOUT" })
  });
  assert.deepEqual(await page.on(), { ok: true, total: 2, translated: 1, failed: 1, code: "TIMEOUT" });
});

test("a missing response counts every text as failed", async () => {
  const page = loadPage(`<p>One</p>`, { translate: () => undefined });
  assert.deepEqual(await page.on(), { ok: false, total: 1, translated: 0, failed: 1, code: "NO_RESPONSE" });
});

test("does not overwrite a node the page changed while its translation was in flight", async () => {
  const d = deferred();
  const page = loadPage(`<p id="a">Original</p>`, { translate: () => d.promise });
  const pending = page.on();
  await settle();
  page.$("#a").firstChild.nodeValue = "Changed by the page";
  d.resolve(["FA(Original)"]);
  const res = await pending;
  assert.equal(page.$("#a").textContent, "Changed by the page");
  // A node skipped this way was neither translated nor failed, so it does not count; before the
  // fix it counted toward `total`, and a run where every node was skipped reported ok:false.
  assert.deepEqual(res, { ok: true, total: 0, translated: 0, failed: 0 });
});

test("does not translate a node removed from the page while in flight", async () => {
  const d = deferred();
  const page = loadPage(`<p id="a">Gone soon</p>`, { translate: () => d.promise });
  const node = page.$("#a").firstChild;
  const pending = page.on();
  await settle();
  page.$("#a").remove();
  d.resolve(["FA(Gone soon)"]);
  const res = await pending;
  assert.equal(node.nodeValue, "Gone soon");
  assert.deepEqual(res, { ok: true, total: 0, translated: 0, failed: 0 });
});

test("turning on twice translates each text once and the second answer covers both runs", async () => {
  const d = deferred();
  let calls = 0;
  const page = loadPage(`<p id="a">Hello</p>`, {
    translate: (texts) => { calls++; return d.promise.then(() => texts.map(t => "FA(" + t + ")")); }
  });
  const first = page.on();
  await settle();
  const second = page.on();
  await settle();
  d.resolve();
  const [r1, r2] = await Promise.all([first, second]);
  assert.equal(calls, 1, "the in-flight node is not sent again");
  assert.deepEqual(r1, { ok: true, total: 1, translated: 1, failed: 0 });
  assert.deepEqual(r2, { ok: true, total: 1, translated: 1, failed: 0 });
  assert.equal(page.$("#a").textContent, "FA(Hello)");
});

test("turning on again after a full run does not re-send translated text", async () => {
  const page = loadPage(`<p>Hello</p>`);
  await page.on();
  const res = await page.on();
  assert.equal(page.batches.length, 1);
  assert.deepEqual(res, { ok: true, total: 0, translated: 0, failed: 0 });
});

// ---- turning translation off ----------------------------------------------------
test("turning off restores the original text and removes the markers", async () => {
  const page = loadPage(`<p id="a">  Hello world  </p>`);
  await page.on();
  const res = await page.off();
  assert.deepEqual(res, { ok: true });
  assert.equal(page.$("#a").textContent, "  Hello world  ");
  assert.ok(!page.$("#a").hasAttribute("fa-trans-applied"));
  assert.ok(!page.document.documentElement.hasAttribute("fa-trans"));
});

test("turning off leaves alone a translated node the page has since rewritten", async () => {
  const page = loadPage(`<p id="a">Counter 1</p>`);
  await page.on();
  page.$("#a").firstChild.nodeValue = "Counter 2";
  await page.off();
  assert.equal(page.$("#a").textContent, "Counter 2");
});

test("a translation that arrives after turning off is discarded", async () => {
  const d = deferred();
  const page = loadPage(`<p id="a">Hello</p>`, { translate: () => d.promise });
  const pending = page.on();
  await settle();
  await page.off();
  d.resolve(["FA(Hello)"]);
  const res = await pending;
  assert.equal(page.$("#a").textContent, "Hello");
  assert.deepEqual(res, { ok: true, total: 0, translated: 0, failed: 0 });
});

test("can be turned on again after turning off", async () => {
  const page = loadPage(`<p id="a">Hello</p>`);
  await page.on();
  await page.off();
  const res = await page.on();
  assert.equal(page.$("#a").textContent, "FA(Hello)");
  assert.deepEqual(res, { ok: true, total: 1, translated: 1, failed: 0 });
  assert.equal(page.batches.length, 2);
});

// ---- content added later (SPA, infinite scroll) ------------------------------
test("translates content added after turning on, once the debounce fires", async () => {
  const page = loadPage(`<div id="feed"><p>First</p></div>`);
  await page.on();
  const p = page.document.createElement("p");
  p.id = "late";
  p.textContent = "Second post";
  page.$("#feed").appendChild(p);
  await settle();
  assert.equal(page.timers.size, 1);
  assert.equal([...page.timers.values()][0].ms, 600);
  assert.equal(page.$("#late").textContent, "Second post", "nothing happens before the debounce");
  page.runTimers();
  await settle();
  assert.equal(page.$("#late").textContent, "FA(Second post)");
  assert.deepEqual(page.batches, [["First"], ["Second post"]]);
});

test("translates text the page rewrites in place", async () => {
  const page = loadPage(`<p id="a">Loading</p>`);
  await page.on();
  page.$("#a").firstChild.nodeValue = "Loaded content";
  await settle();
  page.runTimers();
  await settle();
  assert.equal(page.$("#a").textContent, "FA(Loaded content)");
});

test("its own writes do not trigger another round of translation", async () => {
  const page = loadPage(`<p>Hello</p><p>World</p>`);
  await page.on();
  await settle();
  assert.equal(page.runTimers(), 0, "no debounce was scheduled by our own writes");
  assert.equal(page.batches.length, 1);
});

test("stops watching for new content once turned off", async () => {
  const page = loadPage(`<div id="feed"></div>`);
  await page.on();
  await page.off();
  const p = page.document.createElement("p");
  p.textContent = "After off";
  page.$("#feed").appendChild(p);
  await settle();
  page.runTimers();
  await settle();
  assert.equal(p.textContent, "After off");
  assert.equal(page.batches.length, 0);
});

test("ignores added content that is removed again before the debounce fires", async () => {
  const page = loadPage(`<div id="feed"></div>`);
  await page.on();
  const p = page.document.createElement("p");
  p.textContent = "Toast message";
  page.$("#feed").appendChild(p);
  await settle();
  p.remove();
  await settle();
  page.runTimers();
  await settle();
  assert.equal(page.batches.length, 0);
});

// ---- injection ----------------------------------------------------------------------
test("injecting the script twice registers only one message listener", async () => {
  const page = loadPage(`<p>Hello</p>`);
  page.inject();
  assert.equal(page.listeners.length, 1);
});

test("ignores messages it does not know", () => {
  const page = loadPage(`<p>Hello</p>`);
  let answered = false;
  const ret = page.listeners[0]({ type: "SOMETHING_ELSE" }, {}, () => { answered = true; });
  assert.equal(ret, undefined);
  assert.equal(answered, false);
});

test("does not send a single text node longer than the background accepts", async () => {
  const page = loadPage(`<p id="big">${"word ".repeat(4001)}</p><p id="s">Small</p>`); // > 20,000 chars
  await page.on();
  assert.deepEqual(page.batches, [["Small"]]);
  assert.ok(page.$("#big").textContent.startsWith("word word"));
});

test("turning off after the page rewrote a translated node restores the page's latest text", async () => {
  const page = loadPage(`<p id="a">Loading</p>`);
  await page.on();
  page.$("#a").firstChild.nodeValue = "Loaded content"; // the page replaces our translation
  await settle();
  page.runTimers();
  await settle();
  assert.equal(page.$("#a").textContent, "FA(Loaded content)");
  await page.off();
  assert.equal(page.$("#a").textContent, "Loaded content", "not the stale first text");
});

test("restores a translated node the page detached and attached again", async () => {
  const page = loadPage(`<ul id="list"><li id="a">First item</li></ul><div id="stash"></div>`);
  await page.on();
  const li = page.$("#a");
  li.remove();                     // e.g. a virtualised list recycling rows
  page.$("#stash").appendChild(li);
  await settle();
  page.runTimers();
  await settle();
  await page.off();
  assert.equal(li.textContent, "First item");
  assert.equal(page.batches.length, 1, "re-attaching our translated node does not re-send it");
});


test("does not keep a strong Map/Set of page nodes (removed nodes must be collectable)", () => {
  // jsdom keeps removed nodes alive itself, so this is checked on the source instead of with gc():
  // the only node collections that live as long as the page are WeakMap/WeakSet.
  const decls = [...CONTENT_SRC.matchAll(/const (\w+) = new (Map|Set|WeakMap|WeakSet)\(/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(decls.filter(([name, kind]) => (kind === "Map" || kind === "Set") && name !== "SKIP_TAGS"), [["pendingRoots", "Set"]],
    "only pendingRoots, which is cleared on every debounce and on turn-off, may hold nodes strongly");
});

test("stops re-translating a node the page keeps rewriting (clock, counter), until turned on again", async () => {
  const page = loadPage(`<p id="a">Updated 0 seconds ago</p>`);
  await page.on();
  for (let i = 1; i <= 12; i++) {
    page.$("#a").firstChild.nodeValue = `Updated ${i} seconds ago`;
    await settle();
    page.runTimers();
    await settle();
  }
  assert.equal(page.batches.length, 8, "8 translations per node, then it is left as the page writes it");
  assert.equal(page.$("#a").textContent, "Updated 12 seconds ago");
  await page.off();
  await page.on();
  assert.equal(page.batches.length, 9, "turning on again starts a fresh allowance");
});
