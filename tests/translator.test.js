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
