// Tests for page-style.js (the Vazirmatn @font-face + RTL stylesheet the background inserts into
// translated pages with scripting.insertCSS) and the bundled font files it points at.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pageCss, FONT_FILES } = require("../page-style.js");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const MANIFEST = JSON.parse(read("manifest.json"));
const css = pageCss((p) => "chrome-extension://abc/" + p);

test("loads both weights from inside the extension, not from a CDN", () => {
  assert.match(css, /url\('chrome-extension:\/\/abc\/fonts\/Vazirmatn-Regular\.woff2'\) format\('woff2'\);\s*font-weight: 400/);
  assert.match(css, /url\('chrome-extension:\/\/abc\/fonts\/Vazirmatn-Bold\.woff2'\) format\('woff2'\);\s*font-weight: 700/);
  assert.doesNotMatch(css, /https?:\/\//);
});

test("styles only translated text, and only while translation is on", () => {
  const rules = css.replace(/@font-face\s*{[^}]*}/g, "").trim();
  assert.match(rules, /^html\[fa-trans="on"\] \[fa-trans-applied\] {[^}]*direction: rtl !important;[^}]*}$/);
  assert.match(rules, /font-family: 'VazirmatnExt'/);
});

test("every font file is bundled, web-accessible and a woff2", () => {
  const used = Object.values(FONT_FILES).sort();
  assert.deepEqual(used, ["fonts/Vazirmatn-Bold.woff2", "fonts/Vazirmatn-Regular.woff2"]);
  const war = MANIFEST.web_accessible_resources.flatMap(w => w.resources);
  for (const f of used) {
    assert.ok(war.includes(f), f + " is web-accessible");
    const head = fs.readFileSync(path.join(ROOT, f)).subarray(0, 4).toString("latin1");
    assert.equal(head, "wOF2", f + " is a woff2 file");
  }
  assert.match(read("fonts/OFL.txt"), /SIL OPEN FONT LICENSE Version 1\.1/);
});

test("no script adds a <style> element to the page (CSP style-src would block it)", () => {
  assert.doesNotMatch(read("content.js"), /createElement\(\s*["']style["']\s*\)|\.innerHTML|insertAdjacentHTML/);
  assert.ok(!fs.existsSync(path.join(ROOT, "font.js")), "font.js is gone; the CSS is inserted by the background");
});

test("the background loads page-style.js and hands its CSS to the tab session", () => {
  const bg = read("background.js");
  assert.match(bg, /importScripts\("page-style\.js", "translator\.js", "tab-session\.js"\)/);
  assert.match(bg, /css: FarsifyPageStyle\.pageCss\(/);
});
