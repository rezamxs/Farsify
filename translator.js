// ماژول مترجم: زنجیره‌ی سرویس‌ها (MyMemory ← Google) + کش LRU پایدار + اجرای موازی محدود
// Translator module. Interface: createTranslator({ fetch, storage }).translateBatch(texts)
//   -> Promise<(string|null)[]>, same order as `texts`; null = every service failed.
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

  async function myMemory(fetch, text) {
    const q = encodeURIComponent(text);
    const url = `https://api.mymemory.translated.net/get?q=${q}&langpair=en|fa`;
    const res = await fetch(url);
    const data = await res.json();
    const t = data && data.responseData && data.responseData.translatedText;
    if (!t || /MYMEMORY WARNING|INVALID/i.test(t)) throw new Error("bad");
    return t;
  }

  async function google(fetch, text) {
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fa&dt=t&q=" +
      encodeURIComponent(text);
    const res = await fetch(url);
    const data = await res.json();
    const joined = (data[0] || []).map(s => s[0]).join("");
    if (!joined) throw new Error("bad");
    return joined;
  }

  function createTranslator({
    fetch,
    storage,
    cacheMax = 2000,
    cacheMaxBytes = 4 * 1024 * 1024, // well under the 10 MB storage.local quota
    concurrency = 6,
    persistDelayMs = 2000,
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

    async function tryOr(fn) {
      try { return await fn(); } catch (e) { return null; }
    }

    // هر تکه کامل ترجمه می‌شود یا null؛ قبلاً متن بلندتر از حد سرویس بی‌صدا بریده می‌شد
    async function translatePieces(pieces, translatePiece) {
      const out = [];
      for (const p of pieces) {
        const t = await translatePiece(p);
        if (t == null) return null;
        out.push(t);
      }
      return out.join(" ");
    }

    async function translateUncached(text) {
      if (text.length <= MYMEMORY_MAX) {
        const t = await tryOr(() => myMemory(fetch, text));
        return t != null ? t : tryOr(() => google(fetch, text));
      }
      // بلندتر از حد MyMemory: Google با تکه‌های ≤4800، و در صورت خطا MyMemory با تکه‌های ≤480
      return translatePieces(splitText(text, GOOGLE_MAX), async (chunk) => {
        const t = await tryOr(() => google(fetch, chunk));
        if (t != null) return t;
        return translatePieces(splitText(chunk, MYMEMORY_MAX), (small) => tryOr(() => myMemory(fetch, small)));
      });
    }

    async function translateOne(text) {
      await loadCache();
      const hit = cacheGet(text);
      if (hit !== undefined) return hit;
      const t = await translateUncached(text);
      if (t != null) cacheSet(text, t);
      return t;
    }

    async function translateBatch(texts) {
      const out = new Array(texts.length);
      let idx = 0;
      async function worker() {
        while (idx < texts.length) {
          const i = idx++;
          out[i] = await translateOne(texts[i]);
        }
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, texts.length) }, worker));
      return out;
    }

    return { translateBatch };
  }

  const api = { createTranslator };
  root.FarsifyTranslator = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
