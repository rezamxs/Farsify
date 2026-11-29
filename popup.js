const toggle = document.getElementById("toggle");
const status = document.getElementById("status");

async function getTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

let clearTimer = null;

// روشن/خاموش کردن ترجمه در تب و نمایش نتیجه
function apply(tab, on) {
  if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
  status.textContent = on ? "در حال ترجمه…" : "";
  chrome.runtime.sendMessage({ type: "SET_STATE", tabId: tab.id, on }, (res) => {
    if (!on) return;
    if (toggle.checked !== on) return; // در این فاصله کاربر کلید را خاموش کرده
    const failed = chrome.runtime.lastError || !res || !res.ok;
    status.textContent = failed ? "خطا در ترجمه" : "✓ ترجمه انجام شد";
    if (!failed) clearTimer = setTimeout(() => { status.textContent = ""; }, 2500);
  });
}

(async () => {
  const tab = await getTab();
  chrome.runtime.sendMessage({ type: "GET_STATE", tabId: tab.id }, (res) => {
    const on = !!(res && res.on);
    toggle.checked = on;
    // باز کردن پاپ‌آپ دسترسی activeTab را برای همین تب برمی‌گرداند؛ اگر ترجمه روشن مانده ولی
    // بعد از رفتن به سایت دیگر اعمال نشده، همین حالا دوباره اعمال می‌شود (تکرار آن بی‌ضرر است).
    if (on && tab.url && /^https?:/i.test(tab.url)) apply(tab, true);
  });
})();

toggle.addEventListener("change", async () => {
  apply(await getTab(), toggle.checked);
});
