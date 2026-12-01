// پس‌زمینه: فقط سیم‌کشی رویدادهای مرورگر به ماژول‌های Translator و TabSession.
// کروم (service worker) با importScripts بارگذاری می‌کند؛ فایرفاکس (background.scripts) همه را از manifest می‌گیرد.
if (typeof importScripts === "function") importScripts("page-style.js", "translator.js", "tab-session.js");

const translator = FarsifyTranslator.createTranslator({
  fetch: (url, init) => fetch(url, init),
  storage: chrome.storage.local,
  isOnline: () => !(self.navigator && self.navigator.onLine === false)
});

const tabSession = FarsifyTabSession.createTabSession({
  tabs: chrome.tabs,
  scripting: chrome.scripting,
  session: chrome.storage.session,
  css: FarsifyPageStyle.pageCss((file) => chrome.runtime.getURL(file))
});

// بعد از رفتن به صفحه‌ی جدید یا رفرش، اگر ترجمه برای این تب روشن است دوباره اعمال شود
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete") return;
  tabSession.onNavigated(tabId, tab && tab.url);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabSession.forget(tabId);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === "GET_STATE") {
      sendResponse(await tabSession.getState(msg.tabId));
    } else if (msg.type === "SET_STATE") {
      sendResponse(await tabSession.setOn(msg.tabId, !!msg.on));
    } else if (msg.type === "TRANSLATE_BATCH") {
      // error: کد خطا (RATE_LIMITED، TIMEOUT، ...) برای متن‌هایی که ترجمه نشدند، یا null
      sendResponse(await translator.translateBatchDetailed(msg.texts));
    }
  })();
  return true; // پاسخ async
});
