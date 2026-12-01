// ماژول وضعیت تب: روشن/خاموش بودن ترجمه برای هر تب و اجرای اسکریپت محتوا در آن
// TabSession module. Interface: createTabSession({ tabs, scripting, session, css })
//   getState(tabId)            -> { on }
//   setOn(tabId, on)           -> content script's result ({ ok, total, translated, failed, code? })
//                                 or { ok:false, code: PAGE_ACCESS_DENIED | NO_RESPONSE, error };
//                                 when turning on does not end with ok:true the tab is not left marked on
//   onNavigated(tabId, url)    -> re-applies translation if the tab is on; never throws
//   forget(tabId)              -> drops the tab's state (tab closed)
// `tabs`, `scripting` and `session` are chrome.tabs, chrome.scripting and chrome.storage.session
// (or fakes with the same shape in tests); `css` is the page stylesheet (page-style.js), inserted
// with scripting.insertCSS together with the content script.
(function (root) {
  const CONTENT_FILES = ["content.js"];
  const keyFor = (tabId) => `tab_${tabId}`;

  function createTabSession({ tabs, scripting, session, css = "" }) {
    const attempts = new Map(); // tabId -> شماره‌ی آخرین تلاش برای روشن کردن
    async function isOn(tabId) {
      const key = keyFor(tabId);
      const st = await session.get(key);
      return !!(st && st[key]);
    }

    // اگر اسکریپت محتوا هنوز در صفحه نیست، تزریق و سپس روشن می‌شود.
    // content.js در برابر تزریق دوباره محافظت شده است؛ استایل فقط همراه اولین تزریق در هر صفحه درج می‌شود.
    async function ensureTranslating(tabId) {
      try {
        return await tabs.sendMessage(tabId, { type: "TRANSLATE_ON" });
      } catch (e) {
        try {
          // استایل (فونت + راست‌چین) با insertCSS: برخلاف <style> در صفحه، CSP صفحه جلوی آن را نمی‌گیرد
          if (css) await scripting.insertCSS({ target: { tabId }, css });
          await scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
        } catch (err) {
          // صفحه‌ی داخلی مرورگر، فروشگاه افزونه‌ها، PDF، یا نبود دسترسی به این سایت
          throw Object.assign(new Error(String((err && err.message) || err)), { code: "PAGE_ACCESS_DENIED" });
        }
        return await tabs.sendMessage(tabId, { type: "TRANSLATE_ON" });
      }
    }

    async function getState(tabId) {
      return { on: await isOn(tabId) };
    }

    async function setOn(tabId, on) {
      const key = keyFor(tabId);
      if (!on) {
        attempts.set(tabId, (attempts.get(tabId) || 0) + 1);
        await session.remove(key);
        try { await tabs.sendMessage(tabId, { type: "TRANSLATE_OFF" }); } catch (e) {}
        return { ok: true };
      }
      // وضعیت پیش از ترجمه ذخیره می‌شود تا رفرش/ناوبری در حین ترجمه هم آن را ببیند،
      // ولی اگر ترجمه موفق نشد (صفحه‌ی ممنوع، خطای تزریق، از کار افتادن همه‌ی سرویس‌ها) پاک می‌شود
      // تا تب به‌اشتباه «روشن» نماند.
      const attempt = (attempts.get(tabId) || 0) + 1;
      attempts.set(tabId, attempt);
      await session.set({ [key]: true });
      let result;
      try {
        result = await ensureTranslating(tabId);
      } catch (e) {
        result = { ok: false, code: (e && e.code) || "NO_RESPONSE", error: String((e && e.message) || e) };
      }
      if (!result || typeof result !== "object") result = { ok: false, code: "NO_RESPONSE", error: "no response" };
      // فقط اگر در این فاصله تلاش تازه‌تری (یا خاموش کردن) پیش نیامده
      if (result.ok !== true && attempts.get(tabId) === attempt) {
        try { await session.remove(key); } catch (e) {}
      }
      return result;
    }

    // بعد از رفتن به صفحه‌ی جدید یا رفرش. اگر دسترسی نداریم (activeTab بعد از رفتن به
    // سایت دیگر از بین می‌رود) وضعیت «روشن» حفظ می‌شود تا باز کردن پاپ‌آپ آن را دوباره اعمال کند.
    async function onNavigated(tabId, url) {
      if (url && !/^https?:/i.test(url)) return;
      if (!(await isOn(tabId))) return;
      try { await ensureTranslating(tabId); } catch (e) {}
    }

    async function forget(tabId) {
      attempts.delete(tabId);
      try { await session.remove(keyFor(tabId)); } catch (e) {}
    }

    return { getState, setOn, onNavigated, forget };
  }

  const api = { createTabSession };
  root.FarsifyTabSession = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
