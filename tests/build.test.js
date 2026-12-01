// Tests for build.py: each ZIP holds exactly the files the extension needs at run time.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).version;

// Runtime files only. Adding a file to the package means adding it here on purpose.
const ALLOWED = [
  "background.js", "content.js", "host-access.js", "icon.png", "manifest.json", "messages.js",
  "page-style.js", "popup.html", "popup.js", "tab-session.js", "translator.js",
  "fonts/OFL.txt", "fonts/Vazirmatn-Bold.woff2", "fonts/Vazirmatn-Regular.woff2"
].sort();

let dist;
test.before(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), "farsify-dist-"));
  execFileSync("python3", [path.join(ROOT, "build.py")], { env: { ...process.env, FARSIFY_DIST: dist }, stdio: "pipe" });
});
test.after(() => fs.rmSync(dist, { recursive: true, force: true }));

function zipEntries(zip) {
  const out = execFileSync("python3", ["-c",
    "import sys, zipfile, json; print(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))", zip]);
  return JSON.parse(out.toString()).sort();
}

function zipManifest(zip) {
  const out = execFileSync("python3", ["-c",
    "import sys, zipfile; sys.stdout.write(zipfile.ZipFile(sys.argv[1]).read('manifest.json').decode())", zip]);
  return JSON.parse(out.toString());
}

for (const browser of ["chrome", "firefox"]) {
  test(`${browser} ZIP contains exactly the runtime allowlist (no README, tests or tooling)`, () => {
    const zip = path.join(dist, `${browser}-farsify-v${VERSION}.zip`);
    assert.deepEqual(zipEntries(zip), ALLOWED);
  });
}

test("every background script the Firefox manifest lists is in the ZIP, in load order", () => {
  const m = zipManifest(path.join(dist, `firefox-farsify-v${VERSION}.zip`));
  const bg = m.background.scripts;
  assert.equal(bg[bg.length - 1], "background.js");
  for (const f of bg) assert.ok(ALLOWED.includes(f), f);
  const src = fs.readFileSync(path.join(ROOT, "background.js"), "utf8");
  const imported = /importScripts\(([^)]*)\)/.exec(src)[1].match(/"([^"]+)"/g).map(s => s.slice(1, -1));
  assert.deepEqual(bg.slice(0, -1), imported, "Firefox loads the same files, in the same order, as Chrome's importScripts");
});

test("the Chrome ZIP uses the service worker and no Firefox-only keys", () => {
  const m = zipManifest(path.join(dist, `chrome-farsify-v${VERSION}.zip`));
  assert.equal(m.background.service_worker, "background.js");
  assert.ok(!("browser_specific_settings" in m));
});
