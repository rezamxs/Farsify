const toggle = document.getElementById("toggle");
const status = document.getElementById("status");

const NO_ACCESS = "اجازه‌ی دسترسی به سرویس ترجمه داده نشد";
const NEEDS_ACCESS = "برای ترجمه اجازه‌ی دسترسی لازم است؛ کلید را خاموش و دوباره روشن کنید";

// فایرفاکس ۱۱۵ تا ۱۲۶ دسترسی به میزبان‌های ترجمه‌ی manifest را هنگام نصب نمی‌دهد؛
// پیش از روشن کردن بررسی و در صورت نیاز از کاربر درخواست می‌شود.
const permissionsApi = (typeof browser !== "undefined" && browser.permissions) || chrome.permissions;
const hostAccess = FarsifyHostAccess.createHostAccess({
  permissions: permissionsApi,
  origins: chrome.runtime.getManifest().host_permissions || []
});
const hostCheck = hostAccess.check();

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
  chrome.runtime.sendMessage({ type: "GET_STATE", tabId: tab.id }, async (res) => {
    const on = !!(res && res.on);
    toggle.checked = on;
    // باز کردن پاپ‌آپ دسترسی activeTab را برای همین تب برمی‌گرداند؛ اگر ترجمه روشن مانده ولی
    // بعد از رفتن به سایت دیگر اعمال نشده، همین حالا دوباره اعمال می‌شود (تکرار آن بی‌ضرر است).
    if (on && tab.url && /^https?:/i.test(tab.url)) {
      // بدون کلیک کاربر نمی‌توان اجازه خواست؛ فقط راهنمایی نشان داده می‌شود
      if (await hostCheck) apply(tab, true);
      else if (toggle.checked) status.textContent = NEEDS_ACCESS;
    }
  });
})();

toggle.addEventListener("change", () => {
  if (!toggle.checked) {
    getTab().then((tab) => apply(tab, false));
    return;
  }
  // درخواست اجازه باید همین‌جا و پیش از هر await انجام شود (شرط فایرفاکس برای نمایش پنجره)
  const access = hostAccess.requestFromClick();
  Promise.all([access, getTab()]).then(([granted, tab]) => {
    if (!toggle.checked) return; // در این فاصله کاربر کلید را خاموش کرده
    if (!granted) {
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      toggle.checked = false;
      status.textContent = NO_ACCESS;
      return;
    }
    apply(tab, true);
  });
});
