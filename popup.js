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
