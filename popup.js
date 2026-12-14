const api = globalThis.browser ?? chrome;
const toggle = document.getElementById("toggle");
const statusLabel = document.getElementById("status");
let clearTimer;
let revision = 0;

async function init() {
  toggle.disabled = true;
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    const tabId = tab.id;
    const state = await api.runtime.sendMessage({ type: "GET_STATE", tabId });
    toggle.checked = !!state?.on;
    toggle.addEventListener("change", () => update(tabId));
    toggle.disabled = false;
  } catch {
    statusLabel.textContent = "خطا در دریافت وضعیت صفحه";
  }
}

async function update(tabId) {
  const request = ++revision;
  const on = toggle.checked;
  clearTimeout(clearTimer);
  statusLabel.textContent = on ? "در حال ترجمه…" : "";
  try {
    const res = await api.runtime.sendMessage({ type: "SET_STATE", tabId, on });
    if (request !== revision || !on) return;
    if (!res?.ok) {
      statusLabel.textContent = "خطا در ترجمه";
      return;
    }
    statusLabel.textContent = res.failed ? "بخشی از متن ترجمه نشد" : "✓ ترجمه انجام شد";
    clearTimer = setTimeout(() => { statusLabel.textContent = ""; }, 2500);
  } catch {
    if (request === revision) statusLabel.textContent = "خطا در ارتباط با افزونه";
  }
}

init();
