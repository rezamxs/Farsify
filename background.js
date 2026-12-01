// پس‌زمینه: فقط سیم‌کشی رویدادهای مرورگر به ماژول‌های Translator و TabSession.
// کروم (service worker) با importScripts بارگذاری می‌کند؛ فایرفاکس (background.scripts) همه را از manifest می‌گیرد.
if (typeof importScripts === "function") importScripts("page-style.js", "translator.js", "tab-session.js", "messages.js");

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

const messages = FarsifyMessages.createMessageHandler({
  translator,
  tabSession,
  extensionId: chrome.runtime.id
});

// پیام نامعتبر یا ناشناخته فوراً رد می‌شود (false = پاسخی نمی‌آید)
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const answer = messages.handle(msg, sender);
  if (!answer) return false;
  answer.then(sendResponse, (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true; // پاسخ async
});
