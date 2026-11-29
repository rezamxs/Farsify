// Tests for font.js (the Vazirmatn @font-face injected into translated pages) and the bundled
// font files it points at.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const FONT_SRC = fs.readFileSync(path.join(ROOT, "font.js"), "utf8");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));

function injectFont(times = 1) {
  const dom = new JSDOM(`<!DOCTYPE html><html><head></head><body></body></html>`, { runScripts: "outside-only" });
  dom.window.chrome = { runtime: { getURL: (p) => "chrome-extension://abc/" + p } };
  for (let i = 0; i < times; i++) dom.window.eval(FONT_SRC);
  return dom.window.document;
}

test("loads both weights from inside the extension, not from a CDN", () => {
  const css = injectFont().getElementById("fa-trans-font-style").textContent;
  assert.match(css, /url\('chrome-extension:\/\/abc\/fonts\/Vazirmatn-Regular\.woff2'\) format\('woff2'\);\s*font-weight: 400/);
  assert.match(css, /url\('chrome-extension:\/\/abc\/fonts\/Vazirmatn-Bold\.woff2'\) format\('woff2'\);\s*font-weight: 700/);
  assert.doesNotMatch(css, /https?:\/\//);
});

test("injecting twice adds the style only once", () => {
  assert.equal(injectFont(2).querySelectorAll("#fa-trans-font-style").length, 1);
});

test("every font URL font.js builds is bundled and web-accessible", () => {
  const used = [...FONT_SRC.matchAll(/fontUrl\("([^"]+)"\)/g)].map(m => "fonts/" + m[1]);
  assert.deepEqual(used.sort(), ["fonts/Vazirmatn-Bold.woff2", "fonts/Vazirmatn-Regular.woff2"]);
  const war = MANIFEST.web_accessible_resources.flatMap(w => w.resources);
  for (const f of used) {
    assert.ok(war.includes(f), f + " is web-accessible");
    const head = fs.readFileSync(path.join(ROOT, f)).subarray(0, 4).toString("latin1");
    assert.equal(head, "wOF2", f + " is a woff2 file");
  }
  assert.match(fs.readFileSync(path.join(ROOT, "fonts/OFL.txt"), "utf8"), /SIL OPEN FONT LICENSE Version 1\.1/);
});
