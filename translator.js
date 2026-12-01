// ماژول مترجم: زنجیره‌ی سرویس‌ها (MyMemory ← Google) + کش LRU پایدار + اجرای موازی محدود
// Translator module. Interface: createTranslator({ fetch, storage })
//   .translateBatch(texts)          -> Promise<(string|null)[]>, same order as `texts`; null = every service failed.
//   .translateBatchDetailed(texts)  -> Promise<{ translations, error }>; error is the most useful failure code
//                                      (OFFLINE, RATE_LIMITED, TIMEOUT, NETWORK_ERROR, SERVICE_ERROR, BAD_RESPONSE) or null.
// `storage` is anything shaped like chrome.storage.local ({ get(key), set(obj) } returning promises).
// The cache is persisted as an array of [text, translation] pairs, oldest first, so the LRU
// order survives a restart; the older { text: translation } object format is still read.
// It is capped by entry count and by size (UTF-8 bytes) to stay well under storage.local's 10 MB.
(function (root) {
  const MYMEMORY_MAX = 480;
  const GOOGLE_MAX = 4800;
  const CACHE_KEY = "translation_cache";
  const ENTRY_OVERHEAD = 8; // ["",""], in the stored JSON

  // اندازه‌ی تقریبی رشته در JSON ذخیره‌شده (بایت UTF-8)
  function utf8Bytes(str) {
    let n = 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; } // surrogate pair
      else n += 3;
    }
    return n;
  }

  const entryBytes = (k, v) => utf8Bytes(k) + utf8Bytes(v) + ENTRY_OVERHEAD;

  // قالب ذخیره‌شده → فهرست [متن، ترجمه] به ترتیب قدیمی‌ترین اول. قالب قدیمی (شیء) هم خوانده می‌شود.
  function savedEntries(saved) {
    let entries;
    if (Array.isArray(saved)) entries = saved;
    else if (saved && typeof saved === "object") entries = Object.entries(saved); // v1.2.0 و قبل
    else return [];
    return entries.filter(e => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string");
  }

  // متن بلند را در مرز جمله یا فاصله به تکه‌هایی حداکثر به طول max می‌شکند (بدون حذف هیچ نویسه‌ای جز فاصله‌ی محل برش)
  function splitText(text, max) {
    const chunks = [];
    let rest = text.trim();
    while (rest.length > max) {
      const head = rest.slice(0, max + 1);
      let cut = -1;
      const sentence = /[.!?؟。]\s/g;
      let m;
      while ((m = sentence.exec(head))) cut = m.index + 1;
      if (cut <= 0) cut = head.lastIndexOf(" ");
      if (cut <= 0) cut = max; // کلمه‌ی بی‌فاصله‌ی خیلی بلند: برش سخت
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
    return chunks;
  }

  const REQUEST_TIMEOUT_MS = 12000;
  // کدهای خطا، به ترتیب اولویت نمایش به کاربر وقتی چند خطای مختلف رخ داده
  const ERROR_PRIORITY = ["OFFLINE", "RATE_LIMITED", "TIMEOUT", "NETWORK_ERROR", "SERVICE_ERROR", "BAD_RESPONSE"];

  // خطای سرویس با کد قابل نمایش (TIMEOUT، RATE_LIMITED، SERVICE_ERROR، NETWORK_ERROR، BAD_RESPONSE)
  function serviceError(code, message) {
    const e = new Error(message || code);
    e.code = code;
    return e;
  }

  // یک درخواست GET با سقف زمانی: هم fetch و هم خواندن بدنه محدود به timeoutMs است و درخواست
  // با AbortController لغو می‌شود. پاسخ غیر 2xx (429، 403، 5xx) پیش از res.json() رد می‌شود.
  async function getJson(fetch, url, timeoutMs) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (ctrl) ctrl.abort();
        reject(serviceError("TIMEOUT", `no answer within ${timeoutMs} ms`));
      }, timeoutMs);
    });
    try {
      let res;
      try {
        res = await Promise.race([fetch(url, ctrl ? { signal: ctrl.signal } : undefined), expired]);
      } catch (e) {
        if (e && e.code) throw e;
        if (e && e.name === "AbortError") throw serviceError("TIMEOUT", e.message);
        throw serviceError("NETWORK_ERROR", String((e && e.message) || e)); // DNS، CORS، قطع اتصال
      }
      if (!res || !res.ok) {
        const status = res ? res.status : 0;
        throw serviceError(status === 429 ? "RATE_LIMITED" : "SERVICE_ERROR", "HTTP " + status);
      }
      try {
        return await Promise.race([res.json(), expired]);
      } catch (e) {
        if (e && e.code) throw e;
        throw serviceError("BAD_RESPONSE", String((e && e.message) || e));
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async function myMemory(fetch, text, timeoutMs) {
    const q = encodeURIComponent(text);
    const url = `https://api.mymemory.translated.net/get?q=${q}&langpair=en|fa`;
    const data = await getJson(fetch, url, timeoutMs);
    const t = data && data.responseData && data.responseData.translatedText;
    // MyMemory سهمیه‌ی تمام‌شده را با HTTP 200 و یک «WARNING» در متن ترجمه برمی‌گرداند
    if (typeof t === "string" && /MYMEMORY WARNING/i.test(t)) throw serviceError("RATE_LIMITED", t);
    if (!t || typeof t !== "string" || /INVALID/i.test(t)) throw serviceError("BAD_RESPONSE", "MyMemory: no translation");
    return t;
  }

  async function google(fetch, text, timeoutMs) {
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fa&dt=t&q=" +
      encodeURIComponent(text);
    const data = await getJson(fetch, url, timeoutMs);
    const parts = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
    const joined = parts.map(s => (Array.isArray(s) && typeof s[0] === "string" ? s[0] : "")).join("");
    if (!joined) throw serviceError("BAD_RESPONSE", "Google: no translation");
    return joined;
  }

  function createTranslator({
    fetch,
    storage,
    cacheMax = 2000,
    cacheMaxBytes = 4 * 1024 * 1024, // well under the 10 MB storage.local quota
    concurrency = 6,
    persistDelayMs = 2000,
    timeoutMs = REQUEST_TIMEOUT_MS, // برای هر درخواست
    isOnline = () => true, // برای تشخیص OFFLINE از NETWORK_ERROR (در مرورگر: navigator.onLine)
    setTimer = (fn, ms) => setTimeout(fn, ms)
  }) {
    const cache = new Map(); // متن اصلی → ترجمه (ترتیب درج = قدیمی‌ترین اول)
    let cacheBytes = 0;
    let cacheLoaded = null;
    let persistTimer = null;

    function cacheDelete(text) {
      if (!cache.has(text)) return;
      cacheBytes -= entryBytes(text, cache.get(text));
      cache.delete(text);
    }

    function cacheAppend(text, translated) {
      cacheDelete(text);
      cache.set(text, translated);
      cacheBytes += entryBytes(text, translated);
    }

    function trimCache() {
      while (cache.size > cacheMax || cacheBytes > cacheMaxBytes) {
        cacheDelete(cache.keys().next().value);
      }
    }

    function loadCache() {
      if (!cacheLoaded) {
        cacheLoaded = Promise.resolve().then(() => storage.get(CACHE_KEY)).then((st) => {
          for (const [k, v] of savedEntries(st && st[CACHE_KEY])) {
            if (!cache.has(k)) cacheAppend(k, v);
          }
          trimCache();
        }).catch(() => {});
      }
      return cacheLoaded;
    }

    function persistCache() {
      if (persistTimer) return;
      persistTimer = setTimer(() => {
        persistTimer = null;
        Promise.resolve().then(() => storage.set({ [CACHE_KEY]: [...cache] })).catch(() => {});
      }, persistDelayMs);
    }

    function cacheGet(text) {
      if (!cache.has(text)) return undefined;
      const v = cache.get(text);
      cache.delete(text); // جابه‌جایی به انتهای صف (LRU ساده)؛ اندازه تغییر نمی‌کند
      cache.set(text, v);
      return v;
    }

    function cacheSet(text, translated) {
      // متنی که به‌تنهایی از سقف حجم بزرگ‌تر است کش نمی‌شود (وگرنه بقیه‌ی کش را بیرون می‌ریخت)
      if (entryBytes(text, translated) > cacheMaxBytes) return;
      cacheAppend(text, translated);
      trimCache();
      persistCache();
    }

    // اگر چند خطای مختلف رخ داد، مفیدترین آن برای کاربر گزارش می‌شود
    function worstError(codes) {
      let best = null;
      for (const c of codes) {
        if (!c) continue;
        const r = ERROR_PRIORITY.indexOf(c);
        if (best === null || (r !== -1 && (ERROR_PRIORITY.indexOf(best) === -1 || r < ERROR_PRIORITY.indexOf(best)))) best = c;
      }
      return best;
    }

    // ترجمه‌ی یک متن (بدون کش) → { text, error }؛ text=null یعنی همه‌ی سرویس‌ها خطا دادند
    async function translateUncached(text) {
      const errors = [];
      const attempt = async (fn) => {
        try { return await fn(); } catch (e) {
          let code = (e && e.code) || "SERVICE_ERROR";
          if (code === "NETWORK_ERROR" && !isOnline()) code = "OFFLINE";
          errors.push(code);
          return null;
        }
      };
      // هر تکه کامل ترجمه می‌شود یا null؛ قبلاً متن بلندتر از حد سرویس بی‌صدا بریده می‌شد
      const pieces = async (list, translatePiece) => {
        const out = [];
        for (const p of list) {
          const t = await translatePiece(p);
          if (t == null) return null;
          out.push(t);
        }
        return out.join(" ");
      };
      let t;
      if (text.length <= MYMEMORY_MAX) {
        t = await attempt(() => myMemory(fetch, text, timeoutMs));
        if (t == null) t = await attempt(() => google(fetch, text, timeoutMs));
      } else {
        // بلندتر از حد MyMemory: Google با تکه‌های ≤4800، و در صورت خطا MyMemory با تکه‌های ≤480
        t = await pieces(splitText(text, GOOGLE_MAX), async (chunk) => {
          const g = await attempt(() => google(fetch, chunk, timeoutMs));
          if (g != null) return g;
          return pieces(splitText(chunk, MYMEMORY_MAX), (small) => attempt(() => myMemory(fetch, small, timeoutMs)));
        });
      }
      return t != null ? { text: t, error: null } : { text: null, error: worstError(errors) || "SERVICE_ERROR" };
    }

    const inFlight = new Map(); // متن → Promise ترجمه‌ی در جریان (درخواست تکراری هم‌زمان فرستاده نمی‌شود)

    async function translateOne(text) {
      await loadCache();
      const hit = cacheGet(text);
      if (hit !== undefined) return { text: hit, error: null };
      let pending = inFlight.get(text);
      if (!pending) {
        pending = translateUncached(text).then((r) => {
          if (r.text != null) cacheSet(text, r.text);
          return r;
        }).finally(() => inFlight.delete(text));
        inFlight.set(text, pending);
      }
      return pending;
    }

    // → { translations: (string|null)[], error: کد خطا یا null }
    async function translateBatchDetailed(texts) {
      const out = new Array(texts.length);
      const errors = [];
      let idx = 0;
      async function worker() {
        while (idx < texts.length) {
          const i = idx++;
          const r = await translateOne(texts[i]);
          out[i] = r.text;
          if (r.error) errors.push(r.error);
        }
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, texts.length) }, worker));
      return { translations: out, error: worstError(errors) };
    }

    async function translateBatch(texts) {
      return (await translateBatchDetailed(texts)).translations;
    }

    return { translateBatch, translateBatchDetailed };
  }

  const api = { createTranslator, ERROR_PRIORITY };
  root.FarsifyTranslator = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
