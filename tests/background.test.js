const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function setup(fails = () => false) {
  const calls = [];
  const event = { addListener() {} };
  const browser = {
    storage: { local: { get: async () => ({}) } },
    tabs: { onUpdated: event, onRemoved: event },
    runtime: { onMessage: event }
  };
  const context = vm.createContext({
    browser, TextEncoder, AbortSignal, setTimeout: () => 1,
    async fetch(input) {
      const url = new URL(input);
      calls.push(url);
      if (await fails(url)) return { ok: false };
      const text = url.searchParams.get("q");
      const data = url.searchParams.has("langpair")
        ? { responseData: { translatedText: text } }
        : [[[text]]];
      return { ok: true, json: async () => data };
    }
  });
  vm.runInContext(fs.readFileSync("background.js", "utf8"), context);
  return { calls, translate: context.translateOne, translateText: context.translateText };
}

test("long Unicode text survives both providers including its final words", async () => {
  for (const english of [true, false]) {
    const { calls, translate } = setup();
    const text = "hello  ".repeat(800) + "é😀".repeat(900) + "  final words";
    assert.equal(await translate(text, english), text);
    assert.ok(calls.length > 1);
    for (const url of calls) {
      assert.ok(Buffer.byteLength(url.searchParams.get("q")) <= (english ? 480 : 1500));
    }
  }
});

test("automatic detection and English use different cache entries", async () => {
  const { calls, translate } = setup();
  await translate("chat", true);
  await translate("chat", false);
  await translate("chat", false);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].searchParams.get("langpair"), "en|fa");
  assert.equal(calls[1].searchParams.get("sl"), "auto");
});

test("failed chunks never produce or cache partial translations", async () => {
  let failing = true;
  const { translate } = setup(url => failing && url.searchParams.get("q").includes("end"));
  const text = "first ".repeat(100) + "end";
  assert.equal(await translate(text, true), null);
  failing = false;
  assert.equal(await translate(text, true), text);
});

test("Google handles English when MyMemory is unavailable", async () => {
  const { calls, translate } = setup(url => url.searchParams.has("langpair"));
  assert.equal(await translate("hello", true), "hello");
  assert.equal(calls.length, 2);
});

test("concurrent duplicates share one request and failures can retry", async () => {
  let failing = true;
  const { calls, translate } = setup(() => failing);
  const results = await Promise.all([translate("same", false), translate("same", false)]);
  assert.deepEqual(results, [null, null]);
  assert.equal(calls.length, 1);
  failing = false;
  assert.equal(await translate("same", false), "same");
  assert.equal(calls.length, 2);
});

test("parallel chunks keep their order and respect the global network limit", async () => {
  let active = 0;
  let peak = 0;
  const { translate } = setup(async url => {
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, url.searchParams.get("q").startsWith("0") ? 25 : 2));
    active--;
    return false;
  });
  const text = Array.from({ length: 10 }, (_, i) => String(i).repeat(480)).join("");
  const first = translate(text, true);
  assert.equal(await first, text);
  assert.ok(peak > 1);
  await Promise.all(Array.from({ length: 20 }, (_, i) => translate("word" + i, true)));
  assert.equal(peak, 6);
});

test("glossary and code tokens bypass the translation service", async () => {
  const {calls, translateText} = setup();
  const result = await translateText("Use getData() with C++", true, {terms:"C++ = سی‌پلاس‌پلاس",code:true});
  assert.equal(result, "Use getData() with سی‌پلاس‌پلاس");
  assert.deepEqual(calls.map(url => url.searchParams.get("q")), ["Use","with"]);
});

test("explicit engines never silently switch providers", async () => {
  const {calls, translateText} = setup(() => true);
  for (const engine of ["google","memory","local"]) {
    assert.equal(await translateText("hello",true,{engine}),null);
  }
  assert.deepEqual(calls.map(url => url.hostname), ["translate.googleapis.com","api.mymemory.translated.net","127.0.0.1"]);
});

test("only the popup controls settings and only the active origin translates", async () => {
  const event = {addListener() {}};
  const browser = {
    runtime: {id:"test", getURL:path=>"extension://test/"+path, onMessage:event},
    tabs:{onUpdated:event,onRemoved:event},
    storage:{session:{get:async()=>({tab_7:"https://example.com"})},local:{get:async()=>({})}}
  };
  const ctx = vm.createContext({browser, URL, TextEncoder});
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  const sender = {id:"test",url:"https://example.com/article",tab:{id:7},frameId:0};
  assert.equal((await ctx.handle({type:"CLEAR_CACHE"},sender)).ok,false);
  const batch = {type:"TRANSLATE_BATCH",texts:[]};
  assert.equal((await ctx.handle(batch,sender)).translations.length,0);
  assert.equal((await ctx.handle(batch,{...sender,url:"https://other.example/"})).ok,false);
  assert.equal((await ctx.handle(batch,{...sender,frameId:2})).ok,false);
  const popup = {id:"test",url:browser.runtime.getURL("popup.html")};
  assert.equal((await ctx.handle({type:"CACHE_INFO"},popup)).count,0);
});
