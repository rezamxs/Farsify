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
  assert.equal((await ctx.handle(null,popup)).ok,false);
  assert.equal((await ctx.handle({type:"UNKNOWN_ACTION"},popup)).ok,false);
  assert.equal((await ctx.handle({type:"TRANSLATE_BATCH",texts:"oops"},sender)).ok,false);
});

test("glossary respects word boundaries and preserves domains/URLs", async () => {
  const {calls, translateText} = setup();
  assert.equal(await translateText("Go to Google", false, {engine:"google", terms:"Go = برو"}), "برو to Google");
  assert.equal(await translateText("WAIT for AI", false, {engine:"google", terms:"AI = هوش"}), "WAIT for هوش");
  assert.equal(await translateText("Visit api.example.com and api", false, {engine:"google", terms:"api = واسط", code:true}), "Visit api.example.com and واسط");
  assert.equal(await translateText("See API now", false, {engine:"google", terms:"API = رابط", code:true}), "See رابط now");
  calls.length = 0;
  assert.equal(await translateText("Open https://example.com. Next", false, {engine:"google", code:true}), "Open https://example.com. Next");
  assert.deepEqual(calls.map(u => u.searchParams.get("q")), ["Open", ". Next"]);
});

test("myMemory allows ordinary 'invalid' text and google ignores null entries", async () => {
  const event = {addListener() {}};
  const browser = {
    storage:{local:{get:async()=>({})}},
    tabs:{onUpdated:event,onRemoved:event},
    runtime:{onMessage:event}
  };
  const ctx = vm.createContext({
    browser, TextEncoder, AbortSignal,
    async fetch(input) {
      const url = new URL(input);
      if (url.hostname === "api.mymemory.translated.net") {
        const q = url.searchParams.get("q");
        if (q === "BAD_PAIR") return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:"INVALID LANGUAGE PAIR SPECIFIED"}})};
        return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:"Invalid token"}})};
      }
      return {ok:true,json:async()=>([[["سلام"],null,[null]]])};
    }
  });
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  assert.equal(await ctx.myMemory("Invalid token"), "Invalid token");
  await assert.rejects(() => ctx.myMemory("BAD_PAIR"));
  assert.equal(await ctx.google("hi"), "سلام");
});

test("chunks always makes progress even when limit is smaller than one code point", () => {
  const event = {addListener() {}};
  const ctx = vm.createContext({
    browser:{storage:{local:{get:async()=>({})}},tabs:{onUpdated:event,onRemoved:event},runtime:{onMessage:event}},
    TextEncoder, AbortSignal
  });
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  const it = ctx.chunks("😀a", 2);
  const out = [];
  for (let i = 0; i < 4; i++) {
    const step = it.next();
    if (step.done) break;
    out.push(step.value);
  }
  assert.deepEqual(out, ["😀", "a"]);
});

test("local engine uses 1500-byte chunks and checks HTTP status before JSON", async () => {
  const seen = [];
  const event = {addListener() {}};
  const ctx = vm.createContext({
    browser:{storage:{local:{get:async()=>({})}},tabs:{onUpdated:event,onRemoved:event},runtime:{onMessage:event}},
    TextEncoder, AbortSignal, setTimeout:()=>1,
    async fetch(input, opts) {
      const body = JSON.parse(opts.body);
      seen.push(body.q);
      if (body.q === "HTML_ERR") return {ok:false,status:502,json:async()=>{throw new SyntaxError("Unexpected '<'");}};
      return {ok:true,json:async()=>({translatedText:body.q})};
    }
  });
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  const unique = Array.from({length:200}, (_, i) => "w" + i).join(" ");
  assert.equal(await ctx.translateOne(unique, "local"), unique);
  assert.equal(seen.length, 1);
  await assert.rejects(() => ctx.localTranslate("HTML_ERR"), /502/);
});

test("translateText translates separated fragments concurrently", async () => {
  let active = 0, peak = 0;
  const event = {addListener() {}};
  const ctx = vm.createContext({
    browser:{storage:{local:{get:async()=>({})}},tabs:{onUpdated:event,onRemoved:event},runtime:{onMessage:event}},
    TextEncoder, AbortSignal, setTimeout:()=>1,
    async fetch(input) {
      active++; peak = Math.max(peak, active);
      await new Promise(r => setImmediate(r));
      active--;
      return {ok:true,json:async()=>([[[new URL(input).searchParams.get("q")]]])};
    }
  });
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  await ctx.translateText("one API two API three API four", false, {engine:"google", code:true});
  assert.ok(peak > 1);
});

test("cache persists, ignores non-string entries, respects byte cap, and clears cleanly", async () => {
  const stored = {translation_cache_v2:{bad:123, "auto:old":"قدیمی"}};
  let scheduled = [];
  const event = {addListener() {}};
  const browser = {
    runtime:{id:"t",getURL:p=>"ext://"+p,onMessage:event},
    tabs:{onUpdated:event,onRemoved:event},
    storage:{local:{
      get:async()=>({...stored}),
      set:async data=>Object.assign(stored,data),
      remove:async keys=>keys.forEach(k=>delete stored[k])
    }}
  };
  const ctx = vm.createContext({
    browser, TextEncoder, AbortSignal, URL,
    setTimeout:fn=>{scheduled.push(fn);return scheduled.length;},
    clearTimeout:()=>{scheduled=[];},
    async fetch(input) {
      const q = new URL(input).searchParams.get("q");
      return {ok:true,json:async()=>([[[q]]])};
    }
  });
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  const popup = {id:"t",url:"ext://popup.html"};
  assert.equal((await ctx.handle({type:"CACHE_INFO"},popup)).count, 1);
  await ctx.translateOne("alpha", false);
  assert.ok(scheduled.length > 0);
  await scheduled.shift()();
  assert.equal(stored.translation_cache_v2["auto:alpha"], "alpha");
  assert.equal(await ctx.handle({type:"CACHE_INFO"},popup).then(r=>r.count), 2);
  ctx.cacheSet("auto:too-big", "x".repeat(5 * 1024 * 1024));
  assert.equal((await ctx.handle({type:"CACHE_INFO"},popup)).count, 2);
  ctx.cacheSet("auto:evict-a", "a".repeat(2.5 * 1024 * 1024));
  ctx.cacheSet("auto:evict-b", "b".repeat(2.5 * 1024 * 1024));
  assert.equal((await ctx.handle({type:"CACHE_INFO"},popup)).count, 1);
  assert.equal((await ctx.handle({type:"CLEAR_CACHE"},popup)).count, 0);
  assert.equal(stored.translation_cache_v2, undefined);
});

test("onInstalled recreates context menu cleanly and onCommand handles missing tab", async () => {
  const log = [];
  const listeners = {};
  const makeEvent = name => ({addListener(fn){listeners[name]=fn;}});
  const browser = {
    runtime:{id:"t",lastError:null,onInstalled:makeEvent("installed"),onMessage:makeEvent("msg")},
    contextMenus:{
      removeAll(cb){log.push("removeAll");cb();},
      create(props,cb){log.push("create:"+props.id);cb?.();},
      onClicked:makeEvent("clicked")
    },
    tabs:{query:async()=>[],onUpdated:makeEvent("updated"),onRemoved:makeEvent("removed")},
    commands:{onCommand:makeEvent("cmd")},
    storage:{local:{get:async()=>({})},session:{get:async()=>({})}}
  };
  const ctx = vm.createContext({browser,TextEncoder,AbortSignal,URL});
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  listeners.installed({reason:"update"});
  assert.deepEqual(log, ["removeAll","create:persian"]);
  await listeners.cmd("toggle", undefined);
});

test("translateText skips Persian fragments and preserves balanced URL parentheses", async () => {
  const {calls, translateText} = setup();
  const mixed = "این تابع getData() را صدا می‌زند";
  assert.equal(await translateText(mixed, true, {code:true}), mixed);
  assert.equal(calls.length, 0);
  const wiki = "See https://en.wikipedia.org/wiki/Foo_(bar) now";
  assert.equal(await translateText(wiki, false, {engine:"google", code:true}), wiki);
  assert.deepEqual(calls.map(u => u.searchParams.get("q")), ["See", "now"]);
  calls.length = 0;
  const paren = "(https://example.com)";
  assert.equal(await translateText(paren, false, {engine:"google", code:true}), paren);
  assert.equal(calls.length, 0);
});

test("setPage serializes concurrent enable and disable per tab", async () => {
  const event = {addListener() {}};
  const session = {};
  let resolveSet;
  const browser = {
    storage:{
      local:{get:async()=>({prefs:{}})},
      session:{
        set:obj=>new Promise(r=>{resolveSet=()=>{Object.assign(session,obj);r();};}),
        remove:async k=>{delete session[k];},
        get:async k=>({[k]:session[k]})
      }
    },
    tabs:{get:async()=>({url:"https://example.com/a"}),sendMessage:async()=>({active:true}),onUpdated:event,onRemoved:event},
    scripting:{executeScript:async()=>{}},
    runtime:{onMessage:event}
  };
  const ctx = vm.createContext({browser,TextEncoder,AbortSignal,URL});
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  const pOn = ctx.setPage(1, true);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  const pOff = ctx.setPage(1, false);
  resolveSet();
  await Promise.all([pOn, pOff]);
  assert.equal(session.tab_1, undefined);
});

test("loadCache retries after a transient storage failure and fetchWithRetry uses fresh AbortSignals", async () => {
  const event = {addListener() {}};
  let storageCalls = 0;
  const signals = [];
  const browser = {
    runtime:{id:"t",getURL:p=>"ext://"+p,onMessage:event},
    tabs:{onUpdated:event,onRemoved:event},
    storage:{local:{
      get:async()=>{
        storageCalls++;
        if (storageCalls === 1) throw new Error("transient");
        return {translation_cache_v2:{"auto:hi":"سلام"}};
      }
    }}
  };
  const ctx = vm.createContext({
    browser,TextEncoder,AbortSignal,URL,console:{warn(){}},
    setTimeout:fn=>{fn();return 1;},
    async fetch(url, init){
      signals.push(init.signal);
      return {ok:false,status:503,headers:{get:()=>null}};
    }
  });
  vm.runInContext(fs.readFileSync("background.js","utf8"),ctx);
  const popup = {id:"t",url:"ext://popup.html"};
  assert.equal((await ctx.handle({type:"CACHE_INFO"},popup)).count, 0);
  assert.equal((await ctx.handle({type:"CACHE_INFO"},popup)).count, 1);
  assert.equal(storageCalls, 2);
  await ctx.fetchWithRetry("https://example.com", {redirect:"error"}, 6000);
  assert.equal(signals.length, 2);
  assert.notEqual(signals[0], signals[1]);
});

test("mandatory update gate blocks translation when newer release exists and fails open offline", async () => {
  const event = { addListener() {} };
  const store = {};
  let mode = "newer";
  let fetchCalls = 0;
  const browser = {
    runtime: { id: "t", getURL: p => "ext://" + p, getManifest: () => ({ version: "2.0.3" }), onMessage: event },
    tabs: { onUpdated: event, onRemoved: event, get: async () => ({ url: "https://example.com" }) },
    storage: {
      local: {
        get: async k => typeof k === "string" ? { [k]: store[k] } : { ...store },
        set: async obj => Object.assign(store, obj),
      },
      session: { get: async () => ({ tab_1: "https://example.com" }), remove: async () => {} },
    },
  };
  const ctx = vm.createContext({
    browser, TextEncoder, AbortSignal, URL, console: { warn() {} },
    async fetch() {
      fetchCalls++;
      if (mode === "offline") throw new Error("network down");
      if (mode === "newer") {
        return {
          ok: true,
          json: async () => ({
            tag_name: "v2.1.0",
            html_url: "https://github.com/rezamxs/Farsify/releases/tag/v2.1.0",
            draft: false,
            prerelease: false,
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          tag_name: "v2.0.3",
          html_url: "https://github.com/rezamxs/Farsify/releases/tag/v2.0.3",
        }),
      };
    },
  });
  vm.runInContext(fs.readFileSync("background.js", "utf8"), ctx);

  assert.equal(ctx.isNewerVersion("v2.1.0", "2.0.3"), true);
  assert.equal(ctx.isNewerVersion("2.0.3", "2.0.3"), false);
  assert.equal(ctx.isNewerVersion("2.0.2", "2.0.3"), false);

  const popup = { id: "t", url: "ext://popup.html" };
  const tabSender = { id: "t", tab: { id: 1 }, frameId: 0, url: "https://example.com/" };

  const blocked = await ctx.handle({ type: "CHECK_UPDATE" }, popup);
  assert.equal(blocked.updateRequired, true);
  assert.equal(blocked.latestVersion, "2.1.0");
  assert.equal(fetchCalls, 1);

  // Cached result prevents duplicate GitHub API calls and blocks translation
  const batchRes = await ctx.handle({ type: "TRANSLATE_BATCH", texts: ["hello"] }, tabSender);
  assert.equal(batchRes.ok, false);
  assert.equal(batchRes.updateRequired, true);
  assert.equal(fetchCalls, 1);

  // Force recheck on matching version clears the gate
  mode = "same";
  const cleared = await ctx.handle({ type: "CHECK_UPDATE", force: true }, popup);
  assert.equal(cleared.updateRequired, false);

  // Offline / error fails open when no newer version is cached
  delete store.update_check_v1;
  mode = "offline";
  const offline = await ctx.handle({ type: "CHECK_UPDATE", force: true }, popup);
  assert.equal(offline.updateRequired, false);
  assert.equal(offline.offline, true);
});
