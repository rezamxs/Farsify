const toggle = document.getElementById("toggle");
const status = document.getElementById("status");

const NO_ACCESS = "اجازه‌ی دسترسی به سرویس ترجمه داده نشد";
const DONE = "✓ ترجمه انجام شد";
const GENERIC_ERROR = "خطا در ترجمه";

// پیام فارسی برای هر کد خطا (کدها از translator.js، content.js و tab-session.js می‌آیند)
const ERROR_MESSAGES = {
  PAGE_ACCESS_DENIED: "این صفحه قابل ترجمه نیست (صفحه‌های داخلی مرورگر، فروشگاه افزونه‌ها و مانند آن)",
  OFFLINE: "اینترنت قطع است؛ بعد از اتصال دوباره امتحان کنید",
  RATE_LIMITED: "سهمیه‌ی رایگان سرویس ترجمه تمام شده؛ کمی بعد دوباره امتحان کنید",
  TIMEOUT: "سرویس ترجمه پاسخ نداد؛ دوباره امتحان کنید",
  NETWORK_ERROR: "اتصال به سرویس ترجمه برقرار نشد",
  SERVICE_ERROR: "سرویس ترجمه خطا داد؛ کمی بعد دوباره امتحان کنید",
  BAD_RESPONSE: "پاسخ سرویس ترجمه نامعتبر بود",
  NO_RESPONSE: "صفحه پاسخ نداد؛ صفحه را رفرش کنید و دوباره امتحان کنید",
  EXTENSION_ERROR: "ارتباط با افزونه قطع شد؛ صفحه را رفرش کنید و دوباره امتحان کنید"
};

const faNumber = (n) => Number(n).toLocaleString("fa-IR");

// متن وضعیت برای پاسخ SET_STATE؛ failed=true یعنی پیام خطاست
function describeResult(res, lastError) {
  if (lastError || !res) return { text: ERROR_MESSAGES.EXTENSION_ERROR, failed: true };
  if (!res.ok) return { text: ERROR_MESSAGES[res.code] || GENERIC_ERROR, failed: true };
  if (res.failed > 0) {
    const why = ERROR_MESSAGES[res.code];
    return { text: `${DONE}؛ ${faNumber(res.failed)} متن ترجمه نشد` + (why ? ` (${why})` : ""), failed: false, partial: true };
  }
  return { text: DONE, failed: false };
}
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
    const result = describeResult(res, chrome.runtime.lastError);
    status.textContent = result.text;
    // ترجمه‌ی ناموفق در پس‌زمینه پاک شده؛ کلید هم خاموش نشان داده می‌شود
    if (result.failed) toggle.checked = false;
    else if (!result.partial) clearTimer = setTimeout(() => { status.textContent = ""; }, 2500);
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
