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
    browser, TextEncoder, setTimeout: () => 1,
    async fetch(input) {
      const url = new URL(input);
      calls.push(url);
      if (fails(url)) return { ok: false };
      const text = url.searchParams.get("q");
      const data = url.searchParams.has("langpair")
        ? { responseData: { translatedText: text } }
        : [[[text]]];
      return { ok: true, json: async () => data };
    }
  });
  vm.runInContext(fs.readFileSync("background.js", "utf8"), context);
  return { calls, translate: context.translateOne };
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
