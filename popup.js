const api = globalThis.browser ?? chrome;
const hero = document.getElementById("hero");
const toggle = document.getElementById("toggle");
const statusLabel = document.getElementById("status");
const bar = document.getElementById("progress");
let timer;

function syncHero() {
  hero?.classList.toggle("is-on", toggle.checked);
}

function follow(tabId) {
  const request = revision;
  async function refresh() {
    if (request !== revision || !toggle.checked) return;
    try {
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
let updateBlocked = false;

function showUpdateGate(info) {
  const gate = document.getElementById("updateGate");
  const detail = document.getElementById("updateDetail");
  const link = document.getElementById("updateLink");
  const recheck = document.getElementById("recheckUpdate");
  const blocked = Boolean(info?.updateRequired);
  updateBlocked = blocked;
  gate.hidden = !blocked;
  if (blocked) {
    detail.textContent = `نسخهٔ فعلی: v${info.currentVersion} · نسخهٔ جدید: v${info.latestVersion}. برای ادامهٔ استفاده از افزونه باید به‌روزرسانی کنید.`;
    if (info.releaseUrl) link.href = info.releaseUrl;
    clearInterval(timer);
    bar.hidden = true;
    toggle.disabled = true;
    document.getElementById("auto").disabled = true;
    document.getElementById("save").disabled = true;
    statusLabel.textContent = "نیاز به به‌روزرسانی افزونه";
  }
  if (recheck && !recheck.dataset.wired) {
    recheck.dataset.wired = "1";
    recheck.onclick = async () => {
      recheck.disabled = true;
      try {
        const next = await api.runtime.sendMessage({ type: "CHECK_UPDATE", force: true });
        showUpdateGate(next);
        if (!next?.updateRequired) {
          document.getElementById("save").disabled = false;
          await init();
        }
      } finally {
        recheck.disabled = false;
      }
    };
  }
}

async function init() {
  toggle.disabled = true;
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    const tabId = tab.id;
    await settings(tab);
    const updateInfo = await api.runtime.sendMessage({ type: "CHECK_UPDATE" }).catch(() => null);
    showUpdateGate(updateInfo);
    if (updateBlocked) return;
    const state = await api.runtime.sendMessage({ type: "GET_STATE", tabId });
    toggle.checked = !!state?.on;
    syncHero();
    if (toggle.checked) follow(tabId);
    toggle.addEventListener("change", () => update(tabId));
    toggle.disabled = !/^https?:/.test(tab.url);
  } catch {
    statusLabel.textContent = "خطا در دریافت وضعیت صفحه";
  }
}

async function update(tabId) {
  const request = ++revision;
  const on = toggle.checked;
  syncHero();
  clearInterval(timer);
  bar.hidden = true;
  if (on) follow(tabId);
  statusLabel.textContent = on ? "در حال ترجمه…" : "";
  try {
    const res = await api.runtime.sendMessage({ type: "SET_STATE", tabId, on });
    if (request !== revision) return;
    if (res?.updateRequired) {
      toggle.checked = false;
      syncHero();
      showUpdateGate(res);
      return;
    }
    if (res?.ok === false && !res.active) {
      toggle.checked = !on;
      syncHero();
      clearInterval(timer);
      statusLabel.textContent = "تغییر وضعیت صفحه انجام نشد";
      return;
    }
    if (!on) return;
    if (!res?.ok) {
      statusLabel.textContent = "خطا در ترجمه";
      return;
    }
    statusLabel.textContent = res.failed ? "بخشی از متن ترجمه نشد" : "✓ ترجمه انجام شد";

  } catch {
    if (request === revision) {
      clearInterval(timer);
      toggle.checked = !on;
      syncHero();
      statusLabel.textContent = "خطا در ارتباط با افزونه";
    }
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
    el("auto").disabled = true;
    try {
      if (on && !await api.permissions.request({origins:[url.protocol + "//" + url.hostname + "/*"]})) throw Error();
      await api.storage.local.set({[siteKey]:on});
      if (!on) {
        await api.runtime.sendMessage({type:"FORGET_SITE",origin:url.origin});
        const origin = url.protocol + "//" + url.hostname + "/*";
        const all = await api.storage.local.get(null);
        const shared = Object.keys(all).some(key => {
          if (!key.startsWith("site:") || !all[key]) return false;
          try {
            const other = new URL(key.slice(5));
            return other.hostname === url.hostname && other.protocol === url.protocol;
          } catch {
            return false;
          }
        });
        if (!shared && url.hostname !== "127.0.0.1" &&
            !api.runtime.getManifest().host_permissions.includes(origin)) {
          await api.permissions.remove({origins:[origin]}).catch(() => false);
        }
        clearInterval(timer);
        bar.hidden = true;
        toggle.checked = false;
        syncHero();
        statusLabel.textContent = "";
        el("notice").textContent = "ترجمهٔ خودکار و ترجمهٔ تب‌های باز این سایت خاموش شد.";
      } else {
        el("notice").textContent = "از بارگذاری بعدی سایت اعمال می‌شود.";
      }
    } catch {
      el("auto").checked = !on;
      el("notice").textContent = on ? "اجازهٔ دسترسی به سایت داده نشد." : "لغو ترجمهٔ خودکار سایت انجام نشد.";
    } finally {
      el("auto").disabled = false;
    }
  };
  async function cache(type) {
    const info = await api.runtime.sendMessage({type});
    if (!Number.isFinite(info?.count)) {
      el("usage").textContent = "خطا در دسترسی به کش";
      return;
    }
    el("usage").textContent = info.count.toLocaleString("fa-IR") + " مورد · " +
      Math.ceil(info.bytes / 1024).toLocaleString("fa-IR") + " کیلوبایت";
  }
  el("clear").onclick = () => cache("CLEAR_CACHE")
    .then(() => { el("notice").textContent = "کش پاک شد."; })
    .catch(() => { el("usage").textContent = "خطا در دسترسی به کش"; });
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
    } catch {
      el("notice").textContent = "ذخیرهٔ تنظیمات انجام نشد.";
      return;
    }
    if (prefs.engine !== "local" && api.permissions?.remove) {
      try {
        const all = await api.storage.local.get(null);
        const keepLocal = Object.keys(all).some(key => {
          if (!key.startsWith("site:") || !all[key]) return false;
          try {
            const other = new URL(key.slice(5));
            return other.hostname === "127.0.0.1" && other.protocol === "http:";
          } catch {
            return false;
          }
        });
        if (!keepLocal) await api.permissions.remove({origins:["http://127.0.0.1/*"]}).catch(() => false);
      } catch {
        // Optional permission cleanup must not fail saving.
      }
    }
    if (toggle.checked) {
      try {
        await api.tabs.sendMessage(tab.id,{type:"TRANSLATE_OFF"});
        await update(tab.id);
      } catch {
        el("notice").textContent = "ذخیره شد، اما اعمال دوباره روی این تب انجام نشد.";
        return;
      }
    }
    el("notice").textContent = "ذخیره شد.";
  };
}
