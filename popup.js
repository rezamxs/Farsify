const api = globalThis.browser ?? chrome;
const toggle = document.getElementById("toggle");
const statusLabel = document.getElementById("status");
const bar = document.getElementById("progress");
let timer;

function follow(tabId) {
  const request = revision;
  async function refresh() {
    if (request !== revision || !toggle.checked) return;
    try {
      await settings(tab);
    const state = await api.tabs.sendMessage(tabId, { type: "GET_PROGRESS" });
      if (request !== revision || !state?.active || !state.total) return;
      bar.hidden = false;
      bar.max = state.total;
      bar.value = state.done;
      const percent = Math.floor(100 * state.done / state.total).toLocaleString("fa-IR");
      statusLabel.textContent = "پردازش بخش‌های دیده‌شده: " + percent + "٪";
      if (state.failed) statusLabel.textContent += " · " + state.failed.toLocaleString("fa-IR") + " ناموفق";
    } catch {
      // The content script may still be loading.
    }
  }
  refresh();
  timer = setInterval(refresh, 400);
}

let revision = 0;

async function init() {
  toggle.disabled = true;
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    const tabId = tab.id;
    await settings(tab);
    const state = await api.runtime.sendMessage({ type: "GET_STATE", tabId });
    toggle.checked = !!state?.on;
    if (toggle.checked) follow(tabId);
    toggle.addEventListener("change", () => update(tabId));
    toggle.disabled = false;
  } catch {
    statusLabel.textContent = "خطا در دریافت وضعیت صفحه";
  }
}

async function update(tabId) {
  const request = ++revision;
  const on = toggle.checked;
  clearInterval(timer);
  bar.hidden = true;
  if (on) follow(tabId);
  statusLabel.textContent = on ? "در حال ترجمه…" : "";
  try {
    const res = await api.runtime.sendMessage({ type: "SET_STATE", tabId, on });
    if (request !== revision || !on) return;
    if (!res?.ok) {
      statusLabel.textContent = "خطا در ترجمه";
      return;
    }
    statusLabel.textContent = res.failed ? "بخشی از متن ترجمه نشد" : "✓ ترجمه انجام شد";

  } catch {
    if (request === revision) statusLabel.textContent = "خطا در ارتباط با افزونه";
  }
}

init();

async function settings(tab) {
  const el = id => document.getElementById(id);
  const fields = ["theme","engine","dual","hover","code","stream","font","size","weight","spacing","terms"];
  const url = /^https?:/.test(tab.url) ? new URL(tab.url) : null;
  const siteKey = url && "site:" + url.origin;
  const saved = await api.storage.local.get(siteKey ? ["prefs",siteKey] : ["prefs"]);
  for (const id of fields) {
    const field = el(id);
    if (saved.prefs?.[id] !== undefined) field[field.type === "checkbox" ? "checked" : "value"] = saved.prefs[id];
  }
  function preview() {
    document.documentElement.dataset.theme = el("theme").value === "auto"
      ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : el("theme").value;
    el("local").hidden = el("engine").value !== "local";
  }
  preview();
  el("theme").onchange = el("engine").onchange = preview;
  el("site").textContent = url?.hostname || "صفحهٔ داخلی مرورگر";
  el("auto").disabled = !url;
  el("auto").checked = !!saved[siteKey];
  el("auto").onchange = async () => {
    const on = el("auto").checked;
    try {
      if (on && !await api.permissions.request({origins:[url.protocol + "//" + url.hostname + "/*"]})) throw Error();
      await api.storage.local.set({[siteKey]:on});
      el("notice").textContent = "از بارگذاری بعدی سایت اعمال می‌شود.";
    } catch {
      el("auto").checked = !on;
      el("notice").textContent = "اجازهٔ دسترسی به سایت داده نشد.";
    }
  };
  async function cache(type) {
    const info = await api.runtime.sendMessage({type});
    el("usage").textContent = info.count + " مورد · " + Math.ceil(info.bytes / 1024) + " کیلوبایت";
  }
  el("clear").onclick = () => cache("CLEAR_CACHE");
  cache("CACHE_INFO").catch(() => {});
  el("save").onclick = async () => {
    const prefs = {};
    for (const id of fields) {
      const field = el(id);
      prefs[id] = field.type === "checkbox" ? field.checked : field.value;
    }
    if (prefs.terms.split("\n").some(line => line.trim() && !/^[^=]+=[^=]+$/.test(line.trim()))) {
      el("notice").textContent = "هر سطر را به شکل واژه = معنی وارد کنید.";
      return;
    }
    try {
      if (prefs.engine === "local" && !await api.permissions.request({origins:["http://127.0.0.1/*"]})) throw Error();
      await api.storage.local.set({prefs});
      el("notice").textContent = "ذخیره شد.";
      if (toggle.checked) {
        await api.tabs.sendMessage(tab.id,{type:"TRANSLATE_OFF"});
        await update(tab.id);
      }
    } catch {
      el("notice").textContent = "ذخیره یا اعمال تنظیمات انجام نشد.";
    }
  };
}
