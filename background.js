const api = globalThis.browser ?? chrome;

async function myMemory(text) {
  const url = "https://api.mymemory.translated.net/get?q=" +
    encodeURIComponent(text) + "&langpair=en|fa";
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error("MyMemory HTTP error");
  const data = await res.json();
  const t = data?.responseData?.translatedText;
  if (Number(data?.responseStatus ?? 200) !== 200 || !t?.trim() || /MYMEMORY WARNING|INVALID/i.test(t)) {
    throw new Error("MyMemory translation failed");
  }
  return t;
}

async function google(text) {
  const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fa&dt=t&q=" +
    encodeURIComponent(text);
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error("Google HTTP error");
  const data = await res.json();
  const joined = (data[0] || []).map(s => s[0]).join("");
  if (!joined.trim()) throw new Error("Google translation failed");
  return joined;
}

// Stay below MyMemory's byte limit without cutting UTF-8 characters.
// Prefer whitespace boundaries and keep separators outside the API call.
function* chunks(text, limit) {
  const encoder = new TextEncoder();
  let start = 0;
  while (start < text.length) {
    let end = start;
    let boundary = start;
    let bytes = 0;
    while (end < text.length) {
      const char = String.fromCodePoint(text.codePointAt(end));
      bytes += encoder.encode(char).length;
      if (bytes > limit) break;
      end += char.length;
      if (/\s/u.test(char)) boundary = end;
    }
    if (end < text.length && boundary > start) end = boundary;
    yield text.slice(start, end);
    start = end;
  }
}

// ---- کش ترجمه: Map در حافظه + api.storage.local (حداکثر ~۲۰۰۰ مورد) ----
const CACHE_KEY = "translation_cache_v2";
const CACHE_MAX = 2000;
const cache = new Map(); // متن اصلی → ترجمه (ترتیب درج = قدیمی‌ترین اول)
let cacheLoaded = null;
let persistTimer = null;

function loadCache() {
  if (!cacheLoaded) {
    cacheLoaded = api.storage.local.get(CACHE_KEY).then((st) => {
      const saved = st[CACHE_KEY];
      if (saved && typeof saved === "object") {
        for (const [k, v] of Object.entries(saved)) {
          if (!cache.has(k)) cache.set(k, v);
        }
        trimCache();
      }
    }).catch(() => {});
  }
  return cacheLoaded;
}

function trimCache() {
  while (cache.size > CACHE_MAX) {
    cache.delete(cache.keys().next().value);
  }
}

function persistCache() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    api.storage.local.set({ [CACHE_KEY]: Object.fromEntries(cache) }).catch(() => {});
  }, 2000);
}

function cacheGet(text) {
  if (!cache.has(text)) return undefined;
  const v = cache.get(text);
  cache.delete(text); // جابه‌جایی به انتهای صف (LRU ساده)
  cache.set(text, v);
  return v;
}

function cacheSet(text, translated) {
  cache.delete(text);
  cache.set(text, translated);
  trimCache();
  persistCache();
}

// Share the network budget across tabs, concurrent batches and long nodes.
const pending = new Map();
const waiting = [];
let available = 6;

async function requestChunk(body, english) {
  if (available > 0) available--;
  else await new Promise(resolve => waiting.push(resolve));
  try {
    if (english) return await myMemory(body).catch(() => google(body));
    return await google(body);
  } finally {
    if (waiting.length) waiting.shift()();
    else available++;
  }
}

function translateChunk(body, english) {
  const key = (english ? "en:" : "auto:") + body;
  if (!pending.has(key)) {
    pending.set(key, requestChunk(body, english).finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

async function translateOne(text, english) {
  const key = (english ? "en:" : "auto:") + text;
  await loadCache();
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;

  const parts = Array.from(chunks(text, english ? 480 : 1500));
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < parts.length) {
      const index = next++;
      const body = parts[index].trim();
      if (!body) continue;
      try {
        const translated = await translateChunk(body, english);
        parts[index] = parts[index].replace(body, () => translated);
      } catch {
        failed = true;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, parts.length) }, worker));
  if (failed) return null;
  const result = parts.join("");
  cacheSet(key, result);
  return result;
}

function translateBatch(texts, english = []) {
  return Promise.all(texts.map((text, i) => translateOne(text, english[i] === true)));
}

// تزریق اسکریپت‌ها (در صورت نیاز) و روشن کردن ترجمه در یک تب
async function enableInTab(tabId) {
  try {
    return await api.tabs.sendMessage(tabId, { type: "TRANSLATE_ON" });
  } catch (e) {
    // صفحه هنوز اسکریپت تزریق نشده — تزریق دستی
    await api.scripting.executeScript({
      target: { tabId },
      files: ["font.js", "content.js"]
    });
    return await api.tabs.sendMessage(tabId, { type: "TRANSLATE_ON" });
  }
}

// بعد از رفتن به صفحه‌ی جدید یا رفرش، اگر ترجمه برای این تب روشن است دوباره اعمال شود
api.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== "complete") return;
  if (tab && tab.url && !/^https?:/i.test(tab.url)) return;
  const key = `tab_${tabId}`;
  const st = await api.storage.session.get(key);
  if (!st[key]) return;
  try {
    // font.js و content.js در برابر تزریق دوباره محافظت شده‌اند
    await api.scripting.executeScript({
      target: { tabId },
      files: ["font.js", "content.js"]
    });
    await api.tabs.sendMessage(tabId, { type: "TRANSLATE_ON" });
  } catch (e) {
    // بدون مجوز دسترسی به این سایت (activeTab بعد از رفتن به دامنه‌ی دیگر از بین می‌رود)
  }
});

api.tabs.onRemoved.addListener((tabId) => {
  api.storage.session.remove(`tab_${tabId}`).catch(() => {});
});

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === "GET_STATE") {
      const key = `tab_${msg.tabId}`;
      const st = await api.storage.session.get(key);
      sendResponse({ on: !!st[key] });
    } else if (msg.type === "SET_STATE") {
      const key = `tab_${msg.tabId}`;
      if (msg.on) {
        await api.storage.session.set({ [key]: true });
        let result;
        try {
          result = await enableInTab(msg.tabId);
        } catch (e) {
          result = { ok: false, error: String(e && e.message || e) };
        }
        sendResponse(result && typeof result === "object" ? result : { ok: false, error: "no response" });
      } else {
        await api.storage.session.remove(key);
        try { await api.tabs.sendMessage(msg.tabId, { type: "TRANSLATE_OFF" }); } catch (e) {}
        sendResponse({ ok: true });
      }
    } else if (msg.type === "TRANSLATE_BATCH") {
      sendResponse({ translations: await translateBatch(msg.texts, msg.english) });
    }
  })();
  return true; // پاسخ async
});
