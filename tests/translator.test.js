// Tests for the Translator module (translator.js), driven through its interface:
// createTranslator({ fetch, storage }).translateBatch(texts) -> Promise<(string|null)[]>
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTranslator } = require("../translator.js");

// ---- adapters used by the tests -------------------------------------------
function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(key) { return key in data ? { [key]: data[key] } : {}; },
    async set(obj) { Object.assign(data, obj); }
  };
}

function jsonResponse(body) {
  return { ok: true, status: 200, json: async () => body };
}

// A fake network: MyMemory and Google behaviours are plain functions of the query text.
function fakeNetwork({ myMemory, google }) {
  const calls = [];
  const fetch = async (url) => {
    const u = new URL(url);
    const q = u.searchParams.get("q");
    if (u.hostname === "api.mymemory.translated.net") {
      calls.push({ api: "mymemory", q });
      return jsonResponse(myMemory(q));
    }
    if (u.hostname === "translate.googleapis.com") {
      calls.push({ api: "google", q });
      return jsonResponse(google(q));
    }
    throw new Error("unexpected url " + url);
  };
  return { fetch, calls };
}

const mmOk = (q) => ({ responseStatus: 200, responseData: { translatedText: "fa:" + q } });
const googleOk = (q) => [[["g:" + q, q]]];
const fail = () => { throw new Error("down"); };

const noTimers = { setTimer: () => 0 }; // persistence is not under test here

// ---- behaviour -------------------------------------------------------------
test("translates text through MyMemory first", async () => {
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  assert.deepEqual(await t.translateBatch(["Hello"]), ["fa:Hello"]);
  assert.deepEqual(net.calls.map(c => c.api), ["mymemory"]);
});

test("falls back to Google when MyMemory reports its quota is used up", async () => {
  const net = fakeNetwork({
    myMemory: () => ({ responseStatus: 429, responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY" } }),
    google: googleOk
  });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  assert.deepEqual(await t.translateBatch(["Hello"]), ["g:Hello"]);
});

test("returns null for a text when both services fail", async () => {
  const net = fakeNetwork({ myMemory: fail, google: fail });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  assert.deepEqual(await t.translateBatch(["Hello", "World"]), [null, null]);
});

test("serves a repeated text from the cache without another request", async () => {
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  await t.translateBatch(["Hello"]);
  assert.deepEqual(await t.translateBatch(["Hello"]), ["fa:Hello"]);
  assert.equal(net.calls.length, 1);
});

test("restores translations persisted by an earlier session", async () => {
  const storage = memoryStorage();
  let flush;
  const first = createTranslator({
    fetch: fakeNetwork({ myMemory: mmOk, google: googleOk }).fetch,
    storage, setTimer: (fn) => { flush = fn; return 1; }
  });
  await first.translateBatch(["Hello"]);
  flush(); // the debounced persist fires
  await new Promise(r => setImmediate(r));

  const net = fakeNetwork({ myMemory: fail, google: fail });
  const second = createTranslator({ fetch: net.fetch, storage, ...noTimers });
  assert.deepEqual(await second.translateBatch(["Hello"]), ["fa:Hello"]);
  assert.equal(net.calls.length, 0);
});

test("evicts the least recently used translation beyond the cache limit", async () => {
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), cacheMax: 2, ...noTimers });
  await t.translateBatch(["a"]);
  await t.translateBatch(["b"]);
  await t.translateBatch(["a"]); // touch a -> b is now the oldest
  await t.translateBatch(["c"]); // evicts b
  net.calls.length = 0;
  await t.translateBatch(["a", "b"]);
  assert.deepEqual(net.calls.map(c => c.q), ["b"]);
});

test("keeps results in input order under concurrency", async () => {
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  const texts = Array.from({ length: 20 }, (_, i) => "t" + i);
  assert.deepEqual(await t.translateBatch(texts), texts.map(x => "fa:" + x));
});

// ---- bug: long text was silently truncated -----------------------------------
test("translates the whole of a text longer than MyMemory's 480-char limit", async () => {
  const long = ("This is a long paragraph sentence. ").repeat(20).trim(); // ~700 chars
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  const [out] = await t.translateBatch([long]);
  const sent = net.calls.map(c => c.q).join(" ");
  assert.equal(sent.replace(/\s+/g, " "), long, "every character of the source must be sent for translation");
  assert.ok(out && out.length > long.length * 0.9, "translation must cover the whole text");
});

test("translates the whole of a text longer than Google's 4800-char limit", async () => {
  const huge = ("Sentence number words here. ").repeat(250).trim(); // ~7000 chars
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  const [out] = await t.translateBatch([huge]);
  const sent = net.calls.map(c => c.q).join(" ");
  assert.equal(sent.replace(/\s+/g, " "), huge);
  assert.ok(net.calls.every(c => c.q.length <= 4800));
  assert.ok(out);
});

// ---- persisted cache: format, order and size cap -------------------------------
// Runs a translator against `storage`, then fires its debounced persist.
async function translateAndPersist(storage, texts, opts = {}) {
  let flush = null;
  const t = createTranslator({
    fetch: fakeNetwork({ myMemory: mmOk, google: googleOk }).fetch,
    storage, setTimer: (fn) => { flush = fn; return 1; }, ...opts
  });
  for (const text of texts) await t.translateBatch([text]);
  if (flush) flush();
  await new Promise(r => setImmediate(r));
  return t;
}

test("persists the cache as [text, translation] pairs, oldest first", async () => {
  const storage = memoryStorage();
  await translateAndPersist(storage, ["b", "2024", "a"]);
  assert.deepEqual(storage.data.translation_cache, [["b", "fa:b"], ["2024", "fa:2024"], ["a", "fa:a"]]);
});

test("keeps least-recently-used order across a restart, including number-like texts", async () => {
  // Object.fromEntries used to move integer-like keys ("2024") to the front, so they were evicted first.
  const storage = memoryStorage();
  await translateAndPersist(storage, ["old", "2024", "new"], { cacheMax: 3 });
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage, cacheMax: 3, ...noTimers });
  await t.translateBatch(["fresh"]); // loads the 3 saved entries, adds one, evicts the oldest ("old")
  net.calls.length = 0;
  await t.translateBatch(["2024", "new"]);
  assert.deepEqual(net.calls, [], "2024 and new are still cached");
  await t.translateBatch(["old"]);
  assert.deepEqual(net.calls.map(c => c.q), ["old"]);
});

test("reads a cache saved in the old { text: translation } format", async () => {
  const storage = memoryStorage({ translation_cache: { Hello: "سلام", World: "دنیا" } });
  const net = fakeNetwork({ myMemory: fail, google: fail });
  const t = createTranslator({ fetch: net.fetch, storage, ...noTimers });
  assert.deepEqual(await t.translateBatch(["Hello", "World"]), ["سلام", "دنیا"]);
  assert.equal(net.calls.length, 0);
});

test("rewrites an old-format cache in the new format on the next save", async () => {
  const storage = memoryStorage({ translation_cache: { Hello: "سلام" } });
  await translateAndPersist(storage, ["World"]);
  assert.deepEqual(storage.data.translation_cache, [["Hello", "سلام"], ["World", "fa:World"]]);
});

test("ignores a corrupt saved cache instead of failing", async () => {
  for (const bad of ["oops", 42, null, [["ok", "خوب"], ["bad"], [1, 2], "x"]]) {
    const storage = memoryStorage({ translation_cache: bad });
    const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
    const t = createTranslator({ fetch: net.fetch, storage, ...noTimers });
    assert.deepEqual(await t.translateBatch(["Hello"]), ["fa:Hello"]);
  }
  const storage = memoryStorage({ translation_cache: [["ok", "خوب"], ["bad"], [1, 2]] });
  const t = createTranslator({ fetch: fakeNetwork({ myMemory: fail, google: fail }).fetch, storage, ...noTimers });
  assert.deepEqual(await t.translateBatch(["ok"]), ["خوب"]);
});

test("caps the cache by size, evicting the oldest entries first", async () => {
  const storage = memoryStorage();
  // each entry: 100 ASCII chars + "fa:" + 100 chars + 8 overhead = 211 bytes; cap fits 4
  const texts = ["a", "b", "c", "d", "e", "f"].map(ch => ch.repeat(100));
  await translateAndPersist(storage, texts, { cacheMaxBytes: 211 * 4 });
  assert.deepEqual(storage.data.translation_cache.map(([k]) => k[0]), ["c", "d", "e", "f"]);
});

test("counts non-ASCII text by its UTF-8 size", async () => {
  // key: 50 ASCII bytes; value: "س" × 50 = 100 bytes (2 bytes each in UTF-8); + 8 → 158 bytes.
  // Counted as UTF-16 length it would be only 108, and three entries would fit under 400.
  const persian = "س".repeat(50);
  let fetched = 0;
  const t = createTranslator({
    fetch: async () => { fetched++; return jsonResponse({ responseData: { translatedText: persian } }); },
    storage: memoryStorage(), cacheMaxBytes: 400, ...noTimers
  });
  for (const ch of ["a", "b", "c"]) await t.translateBatch([ch.repeat(50)]);
  assert.equal(fetched, 3);
  await t.translateBatch(["b".repeat(50), "c".repeat(50)]);
  assert.equal(fetched, 3, "the two newest are cached");
  await t.translateBatch(["a".repeat(50)]);
  assert.equal(fetched, 4, "the oldest was evicted to stay under the byte cap");
});

test("does not cache a single translation larger than the whole size cap", async () => {
  const storage = memoryStorage();
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage, cacheMaxBytes: 100, ...noTimers });
  await t.translateBatch(["small"]);
  await t.translateBatch(["x".repeat(200)]);
  net.calls.length = 0;
  await t.translateBatch(["small"]);
  assert.deepEqual(net.calls, [], "the small entry was not pushed out by the oversized one");
});

test("drops the oldest entries of a saved cache that is larger than the cap", async () => {
  const saved = Array.from({ length: 10 }, (_, i) => ["k" + i, "v" + i]); // 2+2+8 = 12 bytes each
  const storage = memoryStorage({ translation_cache: saved });
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage, cacheMaxBytes: 12 * 3, ...noTimers });
  await t.translateBatch(["k7", "k8", "k9"]);
  assert.deepEqual(net.calls, []);
  await t.translateBatch(["k6"]);
  assert.deepEqual(net.calls.map(c => c.q), ["k6"]);
});

test("the default caps keep a full cache of long Persian translations under 10 MB", async () => {
  const storage = memoryStorage();
  const fa = "ترجمه ".repeat(300); // ~1,800 chars of Persian ≈ 3.3 KB in UTF-8
  let n = 0;
  let flush = null;
  const t = createTranslator({
    fetch: async () => jsonResponse({ responseData: { translatedText: fa + n } }),
    storage, setTimer: (fn) => { flush = fn; return 1; }
  });
  const texts = Array.from({ length: 2500 }, () => "Long English source paragraph text ".repeat(12) + (n++));
  for (let i = 0; i < texts.length; i += 50) await t.translateBatch(texts.slice(i, i + 50));
  flush();
  await new Promise(r => setImmediate(r));
  const bytes = Buffer.byteLength(JSON.stringify(storage.data.translation_cache), "utf8");
  assert.ok(bytes <= 4 * 1024 * 1024 + 1024, `persisted ${bytes} bytes`);
  assert.ok(storage.data.translation_cache.length < 2000, "the size cap, not the count cap, applied");
});

// ---- HTTP errors and timeouts ----------------------------------------------------
function httpResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("an HTTP error from MyMemory is not read as a translation; Google is tried next", async () => {
  for (const status of [429, 403, 500, 503]) {
    const calls = [];
    const fetch = async (url) => {
      const u = new URL(url);
      calls.push(u.hostname);
      // an error page whose body happens to look like a translation must still be ignored
      if (u.hostname === "api.mymemory.translated.net") return httpResponse(status, { responseData: { translatedText: "error page" } });
      return jsonResponse(googleOk(u.searchParams.get("q")));
    };
    const t = createTranslator({ fetch, storage: memoryStorage(), ...noTimers });
    assert.deepEqual(await t.translateBatch(["Hello"]), ["g:Hello"], "status " + status);
    assert.deepEqual(calls, ["api.mymemory.translated.net", "translate.googleapis.com"]);
  }
});

test("an HTTP error from both services gives null and caches nothing", async () => {
  let n = 0;
  const fetch = async (url) => { n++; return httpResponse(503, [[["bogus", "Hello"]]]); };
  const t = createTranslator({ fetch, storage: memoryStorage(), ...noTimers });
  assert.deepEqual(await t.translateBatch(["Hello"]), [null]);
  assert.deepEqual(await t.translateBatch(["Hello"]), [null]);
  assert.equal(n, 4, "the failure was not cached");
});

test("a request that does not answer in time is aborted and the next service is tried", async () => {
  const signals = [];
  const fetch = (url, init) => {
    const u = new URL(url);
    if (u.hostname === "api.mymemory.translated.net") {
      signals.push(init && init.signal);
      return new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    }
    return Promise.resolve(jsonResponse(googleOk(u.searchParams.get("q"))));
  };
  const t = createTranslator({ fetch, storage: memoryStorage(), timeoutMs: 30, ...noTimers });
  const started = Date.now();
  assert.deepEqual(await t.translateBatch(["Hello"]), ["g:Hello"]);
  assert.ok(Date.now() - started < 2000);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, true, "the hung request was aborted");
});

test("a fetch that ignores the abort signal still times out", async () => {
  const fetch = () => new Promise(() => {}); // never settles
  const t = createTranslator({ fetch, storage: memoryStorage(), timeoutMs: 20, ...noTimers });
  assert.deepEqual(await t.translateBatch(["Hello"]), [null]);
});

test("a response body that never finishes still times out", async () => {
  const fetch = async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) });
  const t = createTranslator({ fetch, storage: memoryStorage(), timeoutMs: 20, ...noTimers });
  assert.deepEqual(await t.translateBatch(["Hello"]), [null]);
});

test("each request gets the 12-second default timeout", async () => {
  const delays = [];
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms) => { delays.push(ms); return realSetTimeout(fn, 0x7fffffff); };
  try {
    const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
    const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
    await t.translateBatch(["Hello"]);
  } finally {
    global.setTimeout = realSetTimeout;
  }
  assert.deepEqual(delays, [12000]);
});

// ---- error codes for the popup ---------------------------------------------------
async function detailed(fetch, texts, opts = {}) {
  const t = createTranslator({ fetch, storage: memoryStorage(), ...noTimers, ...opts });
  return t.translateBatchDetailed(texts);
}

test("reports no error when every text is translated", async () => {
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  assert.deepEqual(await detailed(net.fetch, ["Hi"]), { translations: ["fa:Hi"], error: null });
});

test("reports RATE_LIMITED for HTTP 429 and for MyMemory's quota warning", async () => {
  const quota = () => ({ responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS" } });
  const f429 = async (url) => (new URL(url).hostname === "translate.googleapis.com"
    ? httpResponse(429, null) : jsonResponse(quota()));
  assert.deepEqual(await detailed(f429, ["Hi"]), { translations: [null], error: "RATE_LIMITED" });
});

test("reports SERVICE_ERROR for 403 / 5xx answers", async () => {
  const f = async () => httpResponse(503, null);
  assert.equal((await detailed(f, ["Hi"])).error, "SERVICE_ERROR");
  const g = async () => httpResponse(403, null);
  assert.equal((await detailed(g, ["Hi"])).error, "SERVICE_ERROR");
});

test("reports TIMEOUT when the services do not answer", async () => {
  const f = () => new Promise(() => {});
  assert.deepEqual(await detailed(f, ["Hi"], { timeoutMs: 10 }), { translations: [null], error: "TIMEOUT" });
});

test("reports NETWORK_ERROR when a request cannot be made, OFFLINE when the browser is offline", async () => {
  const f = async () => { throw new TypeError("Failed to fetch"); };
  assert.equal((await detailed(f, ["Hi"])).error, "NETWORK_ERROR");
  assert.equal((await detailed(f, ["Hi"], { isOnline: () => false })).error, "OFFLINE");
});

test("reports BAD_RESPONSE for an answer without a translation", async () => {
  const f = async () => jsonResponse({});
  assert.equal((await detailed(f, ["Hi"])).error, "BAD_RESPONSE");
});

test("when the two services fail differently, the more useful reason wins", async () => {
  // MyMemory times out, Google is rate-limited: RATE_LIMITED tells the user more
  const f = (url) => (new URL(url).hostname === "translate.googleapis.com"
    ? Promise.resolve(httpResponse(429, null)) : new Promise(() => {}));
  assert.equal((await detailed(f, ["Hi"], { timeoutMs: 10 })).error, "RATE_LIMITED");
});

test("translateBatch still returns the plain array", async () => {
  const net = fakeNetwork({ myMemory: mmOk, google: googleOk });
  const t = createTranslator({ fetch: net.fetch, storage: memoryStorage(), ...noTimers });
  assert.deepEqual(await t.translateBatch(["a", "b"]), ["fa:a", "fa:b"]);
});

// ---- concurrent identical texts ------------------------------------------------------
test("identical texts requested at the same time are fetched once", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = [];
  const fetch = async (url) => {
    const q = new URL(url).searchParams.get("q");
    calls.push(q);
    await gate;
    return jsonResponse(mmOk(q));
  };
  const t = createTranslator({ fetch, storage: memoryStorage(), ...noTimers });
  // the same text inside one batch, and in two batches from two tabs at once
  const a = t.translateBatch(["Menu", "Menu", "Home"]);
  const b = t.translateBatch(["Menu", "Home"]);
  await new Promise(r => setImmediate(r));
  release();
  assert.deepEqual(await a, ["fa:Menu", "fa:Menu", "fa:Home"]);
  assert.deepEqual(await b, ["fa:Menu", "fa:Home"]);
  assert.deepEqual(calls.sort(), ["Home", "Menu"]);
});

test("a failed in-flight request is shared, then retried by the next call", async () => {
  let n = 0;
  const fetch = async () => { n++; throw new TypeError("Failed to fetch"); };
  const t = createTranslator({ fetch, storage: memoryStorage(), ...noTimers });
  const [x, y] = await Promise.all([t.translateBatchDetailed(["Hi"]), t.translateBatchDetailed(["Hi"])]);
  assert.deepEqual(x, { translations: [null], error: "NETWORK_ERROR" });
  assert.deepEqual(y, x);
  assert.equal(n, 2, "MyMemory + Google once, shared by both callers");
  await t.translateBatch(["Hi"]);
  assert.equal(n, 4, "not stuck: a later call tries again");
});
