// Tests for the popup wiring (popup.html + host-access.js + popup.js) in a jsdom window, with
// chrome.* / browser.* replaced by fakes. Covers the host-permission prompt for Firefox 115–126.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const MANIFEST = JSON.parse(read("manifest.json"));

const NO_ACCESS = "اجازه‌ی دسترسی به سرویس ترجمه داده نشد";
const NEEDS_ACCESS = "برای ترجمه اجازه‌ی دسترسی لازم است؛ کلید را خاموش و دوباره روشن کنید";

// granted: host origins the browser already allows; userSays: the answer to the prompt;
// stateOn: whether the tab is already marked "on" in the background.
function openPopup({ granted = MANIFEST.host_permissions, userSays = true, stateOn = false,
  url = "https://example.com/", firefox = false, translateOk = true, setStateReply = null } = {}) {
  const html = read("popup.html").replace(/<script src="[^"]+"><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only" });
  const w = dom.window;
  const have = new Set(granted);
  const log = [];
  // Firefox only shows the prompt while handling the user's click.
  let handlingClick = false;

  const permissions = {
    contains: async ({ origins }) => origins.every(o => have.has(o)),
    request({ origins }) {
      log.push(["request", [...origins], handlingClick]);
      if (firefox && !handlingClick) return Promise.reject(new Error("must be called from a user input handler"));
      if (userSays) origins.forEach(o => have.add(o));
      return Promise.resolve(userSays);
    }
  };

  w.chrome = {
    runtime: {
      getManifest: () => MANIFEST,
      lastError: undefined,
      sendMessage(msg, cb) {
        log.push([msg.type, msg.on]);
        setTimeout(() => {
          if (msg.type === "GET_STATE") cb({ on: stateOn });
          else if (msg.type === "SET_STATE") {
            cb(msg.on ? (setStateReply || { ok: translateOk, total: 1, translated: translateOk ? 1 : 0, failed: 0 }) : { ok: true });
          }
        }, 0);
      }
    },
    tabs: { query: async () => [{ id: 7, url }] },
    permissions: firefox ? undefined : permissions
  };
  if (firefox) w.browser = { permissions };

  w.eval(read("host-access.js"));
  w.eval(read("popup.js"));

  const toggle = w.document.getElementById("toggle");
  const status = w.document.getElementById("status");
  return {
    log,
    toggle,
    status: () => status.textContent,
    click() {
      handlingClick = true;
      toggle.checked = !toggle.checked;
      toggle.dispatchEvent(new w.Event("change"));
      handlingClick = false;
    },
    types: () => log.map(e => e[0])
  };
}

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)); };

test("Chrome: hosts granted at install, so turning on translates without a prompt", async () => {
  const p = openPopup();
  await settle();
  p.click();
  await settle();
  assert.deepEqual(p.types(), ["GET_STATE", "SET_STATE"]);
  assert.equal(p.status(), "✓ ترجمه انجام شد");
});

test("Firefox 115–126: asks for the manifest's translation hosts inside the click, then translates", async () => {
  const p = openPopup({ granted: [], firefox: true });
  await settle();
  p.click();
  await settle();
  const req = p.log.find(e => e[0] === "request");
  assert.deepEqual(req, ["request", MANIFEST.host_permissions, true]);
  assert.deepEqual(p.types(), ["GET_STATE", "request", "SET_STATE"]);
  assert.equal(p.toggle.checked, true);
  assert.equal(p.status(), "✓ ترجمه انجام شد");
});

test("Firefox: when the user denies, the switch goes back off with a short message", async () => {
  const p = openPopup({ granted: [], firefox: true, userSays: false });
  await settle();
  p.click();
  await settle();
  assert.deepEqual(p.types(), ["GET_STATE", "request"]);
  assert.equal(p.toggle.checked, false);
  assert.equal(p.status(), NO_ACCESS);
});

test("Firefox: after a grant, the next popup does not ask again", async () => {
  const p = openPopup({ granted: MANIFEST.host_permissions, firefox: true });
  await settle();
  p.click();
  await settle();
  assert.ok(!p.types().includes("request"));
});

test("turning off never asks for permissions", async () => {
  const p = openPopup({ granted: [], stateOn: true, url: "about:blank" });
  await settle();
  assert.equal(p.toggle.checked, true);
  p.click();
  await settle();
  assert.deepEqual(p.types(), ["GET_STATE", "SET_STATE"]);
  assert.deepEqual(p.log[1], ["SET_STATE", false]);
});

test("opening the popup on a tab that is on re-applies the translation when hosts are granted", async () => {
  const p = openPopup({ stateOn: true });
  await settle();
  assert.deepEqual(p.log.map(e => e.slice(0, 2)), [["GET_STATE", undefined], ["SET_STATE", true]]);
});

test("opening the popup on a tab that is on, without host access, explains what to do instead", async () => {
  const p = openPopup({ stateOn: true, granted: [], firefox: true });
  await settle();
  assert.deepEqual(p.types(), ["GET_STATE"]);
  assert.equal(p.status(), NEEDS_ACCESS);
});

test("shows the error when translation fails after access is granted", async () => {
  const p = openPopup({ translateOk: false });
  await settle();
  p.click();
  await settle();
  assert.equal(p.status(), "خطا در ترجمه");
  assert.equal(p.toggle.checked, false, "the background cleared the tab, so the switch shows off");
});

test("shows a specific Persian message for each error code", async () => {
  const cases = {
    PAGE_ACCESS_DENIED: /این صفحه قابل ترجمه نیست/,
    OFFLINE: /اینترنت قطع است/,
    RATE_LIMITED: /سهمیه/,
    TIMEOUT: /پاسخ نداد/,
    NETWORK_ERROR: /اتصال به سرویس ترجمه/,
    SERVICE_ERROR: /سرویس ترجمه خطا داد/,
    BAD_RESPONSE: /نامعتبر/,
    NO_RESPONSE: /صفحه پاسخ نداد/,
    EXTENSION_ERROR: /ارتباط با افزونه/,
    SOMETHING_NEW: /^خطا در ترجمه$/
  };
  for (const [code, re] of Object.entries(cases)) {
    const p = openPopup({ setStateReply: { ok: false, code, error: "x" } });
    await settle();
    p.click();
    await settle();
    assert.match(p.status(), re, code);
    assert.equal(p.toggle.checked, false);
  }
});

test("a partly translated page says how many texts failed and why, and stays on", async () => {
  const p = openPopup({ setStateReply: { ok: true, total: 5, translated: 3, failed: 2, code: "RATE_LIMITED" } });
  await settle();
  p.click();
  await settle();
  assert.match(p.status(), /^✓ ترجمه انجام شد؛ ۲ متن ترجمه نشد \(سهمیه/);
  assert.equal(p.toggle.checked, true);
});

test("popup.html loads host-access.js before popup.js and the font from the package", () => {
  const html = read("popup.html");
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(scripts, ["host-access.js", "popup.js"]);
  assert.match(html, /url\('fonts\/Vazirmatn-Regular\.woff2'\)/);
  assert.doesNotMatch(html, /https?:\/\//);
});
