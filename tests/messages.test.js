// Tests for messages.js: what the background accepts from content scripts and the popup.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createMessageHandler, LIMITS } = require("../messages.js");

const EXT = "farsify-id";
const fromTab = { id: EXT, tab: { id: 5 }, url: "https://example.com/" };
const fromPopup = { id: EXT, url: "chrome-extension://farsify-id/popup.html" };

function setup() {
  const calls = [];
  const translator = { translateBatchDetailed: async (texts) => { calls.push(["translate", texts]); return { translations: texts.map(t => "fa:" + t), error: null }; } };
  const tabSession = {
    getState: async (tabId) => { calls.push(["get", tabId]); return { on: false }; },
    setOn: async (tabId, on) => { calls.push(["set", tabId, on]); return { ok: true }; }
  };
  return { calls, handler: createMessageHandler({ translator, tabSession, extensionId: EXT }) };
}

const INVALID = { translations: [], error: "INVALID_REQUEST" };

test("translates a valid batch from a content script in a tab", async () => {
  const { calls, handler } = setup();
  assert.deepEqual(await handler.handle({ type: "TRANSLATE_BATCH", texts: ["Hello"] }, fromTab), { translations: ["fa:Hello"], error: null });
  assert.equal(calls.length, 1);
});

test("rejects TRANSLATE_BATCH that is not from a tab of this extension", async () => {
  const { calls, handler } = setup();
  const msg = { type: "TRANSLATE_BATCH", texts: ["Hello"] };
  assert.deepEqual(await handler.handle(msg, fromPopup), INVALID);
  assert.deepEqual(await handler.handle(msg, { id: EXT, tab: {} }), INVALID);
  assert.equal(handler.handle(msg, { id: "other-extension", tab: { id: 1 } }), undefined);
  assert.equal(handler.handle(msg, undefined), undefined);
  assert.deepEqual(calls, [], "nothing reached the translation services");
});

test("rejects malformed or oversized batches", async () => {
  const { calls, handler } = setup();
  const bad = [
    undefined, null, "Hello", { 0: "Hello", length: 1 }, [], [1], ["ok", null], [""],
    Array.from({ length: LIMITS.MAX_TEXTS + 1 }, () => "x"),
    ["x".repeat(LIMITS.MAX_TEXT_CHARS + 1)],
    Array.from({ length: 2 }, () => "x".repeat(Math.ceil(LIMITS.MAX_TOTAL_CHARS / 2) + 1))
  ];
  for (const texts of bad) {
    assert.deepEqual(await handler.handle({ type: "TRANSLATE_BATCH", texts }, fromTab), INVALID, JSON.stringify(texts && texts.length));
  }
  assert.deepEqual(calls, []);
});

test("accepts a batch right at the limits", async () => {
  const { calls, handler } = setup();
  const texts = Array.from({ length: LIMITS.MAX_TEXTS }, (_, i) => (i === 0 ? "x".repeat(LIMITS.MAX_TEXT_CHARS) : "y"));
  assert.ok(texts.join("").length <= LIMITS.MAX_TOTAL_CHARS);
  const res = await handler.handle({ type: "TRANSLATE_BATCH", texts }, fromTab);
  assert.equal(res.translations.length, LIMITS.MAX_TEXTS);
  assert.equal(calls.length, 1);
});

test("the content script's batch limits fit inside what the background accepts", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "content.js"), "utf8");
  const num = (name) => Number(new RegExp(`const ${name} = (\\d+)`).exec(src)[1]);
  assert.equal(num("BATCH_NODES"), LIMITS.MAX_TEXTS);
  assert.equal(num("MAX_NODE_CHARS"), LIMITS.MAX_TEXT_CHARS);
  // a batch closes once it reaches BATCH_CHARS, so it can hold just under that plus one full node
  assert.ok(num("BATCH_CHARS") + num("MAX_NODE_CHARS") <= LIMITS.MAX_TOTAL_CHARS);
});

test("GET_STATE / SET_STATE are only accepted from the popup with a numeric tabId", async () => {
  const { calls, handler } = setup();
  assert.deepEqual(await handler.handle({ type: "GET_STATE", tabId: 3 }, fromPopup), { on: false });
  assert.deepEqual(await handler.handle({ type: "SET_STATE", tabId: 3, on: 1 }, fromPopup), { ok: true });
  assert.equal(handler.handle({ type: "SET_STATE", tabId: 3, on: true }, fromTab), undefined, "a page's content script cannot switch tabs");
  assert.equal(handler.handle({ type: "SET_STATE", tabId: "3", on: true }, fromPopup), undefined);
  assert.equal(handler.handle({ type: "GET_STATE" }, fromPopup), undefined);
  assert.deepEqual(calls, [["get", 3], ["set", 3, true]]);
});

test("unknown messages get no answer (the listener closes the channel)", () => {
  const { handler } = setup();
  assert.equal(handler.handle({ type: "SOMETHING" }, fromPopup), undefined);
  assert.equal(handler.handle("TRANSLATE_BATCH", fromTab), undefined);
});
