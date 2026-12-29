const api = globalThis.browser ?? chrome;

const UPDATE_CACHE_KEY = "update_check_v1";
const UPDATE_CHECK_TTL_MS = 6 * 60 * 60 * 1000;
const LATEST_RELEASE_API = "https://api.github.com/repos/rezamxs/Farsify/releases/latest";
const LATEST_RELEASE_PAGE = "https://github.com/rezamxs/Farsify/releases/latest";

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(String(value || "").trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function isNewerVersion(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

let updateCheckInFlight = null;

async function checkForUpdate(force = false) {
  const currentVersion = api.runtime?.getManifest?.()?.version || "0.0.0";
  if (!parseVersion(currentVersion) || typeof api.storage?.local?.get !== "function") {
    return { updateRequired: false, currentVersion, latestVersion: null, releaseUrl: LATEST_RELEASE_PAGE };
  }

  const now = Date.now();
  let cached = null;
  try {
    const stored = await api.storage.local.get(UPDATE_CACHE_KEY);
    const raw = stored?.[UPDATE_CACHE_KEY];
    if (raw && typeof raw === "object" && raw.currentVersion === currentVersion) {
      cached = raw;
    }
  } catch {
    // Ignore storage read errors and fall through to network check.
  }

  if (!force && cached && Number.isFinite(cached.checkedAt) && now - cached.checkedAt < UPDATE_CHECK_TTL_MS) {
    return {
      updateRequired: Boolean(cached.updateRequired && isNewerVersion(cached.latestVersion, currentVersion)),
      currentVersion,
      latestVersion: cached.latestVersion || null,
      releaseUrl: cached.releaseUrl || LATEST_RELEASE_PAGE,
      checkedAt: cached.checkedAt,
    };
  }

  if (updateCheckInFlight && !force) return updateCheckInFlight;

  const task = (async () => {
    try {
      const res = await fetch(LATEST_RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error("Update check HTTP " + res.status);
      const data = await res.json();
      const latestVersion = typeof data?.tag_name === "string" ? data.tag_name.replace(/^v/i, "").trim() : "";
      if (!parseVersion(latestVersion)) throw new Error("Invalid release version");
      const releaseUrl =
        typeof data?.html_url === "string" && data.html_url.startsWith("https://github.com/rezamxs/Farsify/releases/")
          ? data.html_url
          : LATEST_RELEASE_PAGE;
      const updateRequired = !data?.draft && !data?.prerelease && isNewerVersion(latestVersion, currentVersion);
      const record = {
        checkedAt: Date.now(),
        currentVersion,
        latestVersion,
        releaseUrl,
        updateRequired,
      };
      await api.storage.local.set?.({ [UPDATE_CACHE_KEY]: record }).catch(() => {});
      return record;
    } catch {
      // Fail open on network/rate-limit errors, unless a newer release was already confirmed for this version.
      if (cached && cached.updateRequired && isNewerVersion(cached.latestVersion, currentVersion)) {
        return {
          updateRequired: true,
          currentVersion,
          latestVersion: cached.latestVersion,
          releaseUrl: cached.releaseUrl || LATEST_RELEASE_PAGE,
          checkedAt: cached.checkedAt,
          offline: true,
        };
      }
      return {
        updateRequired: false,
        currentVersion,
        latestVersion: null,
        releaseUrl: LATEST_RELEASE_PAGE,
        offline: true,
      };
    }
  })().finally(() => {
    updateCheckInFlight = null;
  });

  if (!force) updateCheckInFlight = task;
  return task;
}

async function fetchWithRetry(url, init, timeoutMs = 6000) {
  const attempt = () => fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const res = await attempt();
  if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
    const waitMs = Math.min(2000, Math.max(200, Number(res.headers?.get?.("Retry-After")) * 1000 || 400));
    await new Promise(resolve => setTimeout(resolve, waitMs));
    return attempt();
  }
  return res;
}

async function myMemory(text) {
  const url = "https://api.mymemory.translated.net/get?q=" +
    encodeURIComponent(text) + "&langpair=en|fa";
  const res = await fetchWithRetry(url, { redirect:"error", credentials:"omit" }, 6000);
  if (!res.ok) throw new Error("MyMemory HTTP error");
  const data = await res.json();
  const t = data?.responseData?.translatedText;
  if (
    Number(data?.responseStatus ?? 200) !== 200 ||
    typeof t !== "string" ||
    !t.trim() ||
    /^(?:MYMEMORY WARNING|INVALID (?:LANGUAGE PAIR|QUERY|EMAIL))/i.test(t)
  ) {
    throw new Error("MyMemory translation failed");
  }
  return t;
}

async function google(text) {
  const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fa&dt=t&q=" +
    encodeURIComponent(text);
  const res = await fetchWithRetry(url, { redirect:"error", credentials:"omit" }, 6000);
  if (!res.ok) throw new Error("Google HTTP error");
  const data = await res.json();
  const segments = Array.isArray(data?.[0]) ? data[0] : [];
  const joined = segments.map(s => (Array.isArray(s) && typeof s[0] === "string" ? s[0] : "")).join("");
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
    if (end === start) end += String.fromCodePoint(text.codePointAt(start)).length;
    else if (end < text.length && boundary > start) end = boundary;
    yield text.slice(start, end);
    start = end;
  }
}

// ---- کش ترجمه: Map در حافظه + api.storage.local (حداکثر ۲۰۰۰ مورد و ۴ مگابایت) ----
const CACHE_KEY = "translation_cache_v2";
const CACHE_MAX = 2000;
const CACHE_MAX_BYTES = 4 * 1024 * 1024;
const cacheEncoder = new TextEncoder();
const cache = new Map(); // متن اصلی → ترجمه (ترتیب درج = قدیمی‌ترین اول)
let cacheBytes = 0;
let cacheLoaded = null;
let persistTimer = null;
let storageOp = Promise.resolve();

function entryBytes(k, v) {
  return cacheEncoder.encode(k).length + cacheEncoder.encode(v).length + 6;
}

function loadCache() {
  if (!cacheLoaded) {
    cacheLoaded = api.storage.local.get(CACHE_KEY).then((st) => {
      const saved = st[CACHE_KEY];
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        for (const [k, v] of Object.entries(saved)) {
          if (typeof v === "string" && !cache.has(k)) {
            cache.set(k, v);
            cacheBytes += entryBytes(k, v);
          }
        }
        trimCache();
      }
    }).catch(err => {
      cacheLoaded = null;
      console.warn("Farsify cache load failed:", err);
    });
  }
  return cacheLoaded;
}

function trimCache() {
  while (cache.size > CACHE_MAX || (cache.size > 0 && cacheBytes > CACHE_MAX_BYTES)) {
    const oldestKey = cache.keys().next().value;
    cacheBytes -= entryBytes(oldestKey, cache.get(oldestKey));
    cache.delete(oldestKey);
  }
}

function persistCache() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const snapshot = Object.fromEntries(cache);
    storageOp = storageOp.then(() =>
      api.storage.local.set({ [CACHE_KEY]: snapshot })
        .catch(err => console.warn("Farsify cache persist failed:", err))
    );
  }, 500);
}

function cacheGet(text) {
  if (!cache.has(text)) return undefined;
  const v = cache.get(text);
  cache.delete(text); // جابه‌جایی به انتهای صف (LRU ساده)
  cache.set(text, v);
  return v;
}

function cacheSet(text, translated) {
  const size = entryBytes(text, translated);
  if (size > CACHE_MAX_BYTES) return;
  if (cache.has(text)) {
    cacheBytes -= entryBytes(text, cache.get(text));
    cache.delete(text);
  }
  cache.set(text, translated);
  cacheBytes += size;
  trimCache();
  persistCache();
}

// Share the network budget across tabs, concurrent batches and long nodes.
const pending = new Map();
const remotePool = { available: 6, waiting: [] };
const localPool = { available: 2, waiting: [] };

async function localTranslate(q) {
  const response = await fetch("http://127.0.0.1:5000/translate", {
    redirect:"error", credentials:"omit", method: "POST", headers: {"Content-Type":"application/json"},
    body: JSON.stringify({q, source:"auto", target:"fa", format:"text"}),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error("Local translation HTTP " + response.status);
  const result = await response.json();
  if (typeof result?.translatedText !== "string" || !result.translatedText.trim()) {
    throw Error("Local translation failed");
  }
  return result.translatedText;
}

function routeKey(route) {
  return typeof route === "string" ? route + ":" : route ? "en:" : "auto:";
}

async function requestChunk(body, english) {
  const pool = english === "local" ? localPool : remotePool;
  if (pool.available > 0) pool.available--;
  else await new Promise(resolve => pool.waiting.push(resolve));
  try {
    if (english === "local") return await localTranslate(body);
    if (english === "memory") return await myMemory(body);
    if (english) return await myMemory(body).catch(() => google(body));
    return await google(body);
  } finally {
    if (pool.waiting.length) pool.waiting.shift()();
    else pool.available++;
  }
}

function translateChunk(body, english) {
  const key = routeKey(english) + body;
  if (!pending.has(key)) {
    pending.set(key, requestChunk(body, english).finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

let cacheEpoch = 0;
async function translateOne(text, english) {
  const epoch = cacheEpoch;
  const key = routeKey(english) + text;
  await loadCache();
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;

  const limit = english === true || english === "memory" ? 480 : 1500;
  const parts = Array.from(chunks(text, limit));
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
  if (epoch === cacheEpoch) cacheSet(key, result);
  return result;
}

function escapeTerm(word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const chars = Array.from(word);
  const lead = /[\p{L}\p{N}_]/u.test(chars[0]) ? String.raw`(?<![\p{L}\p{N}_])` : "";
  const trail = /[\p{L}\p{N}_]/u.test(chars[chars.length - 1]) ? String.raw`(?![\p{L}\p{N}_])` : "";
  return lead + escaped + trail;
}

function hasTranslatableLetter(text) {
  return /\p{L}/u.test(text.replace(/\p{Script=Arabic}+/gu, ""));
}

async function translateText(text, english, prefs) {
  const route = ["local","memory"].includes(prefs.engine) ? prefs.engine : prefs.engine !== "google" && english;
  const terms = new Map();
  for (const line of (prefs.terms || "").split("\n")) {
    const [word, meaning] = line.split("=").map(v => v.trim());
    if (word && meaning) terms.set(word, meaning);
  }
  const patterns = [];
  // Code/URL/domain patterns run before glossary terms so partial keys cannot corrupt domains.
  if (prefs.code) patterns.push(String.raw`https?://(?:[^\s"'<>().,;:!?\])]+|\([^\s"'<>()]*\)|[.,;:!?\]](?=[^\s"'<>]))+|\b\w+(?:\.\w+)+\b|\b\w+\(\)|\b\w+_\w+\b|\b[a-z]+[A-Z]\w*\b|\b[A-Z]{2,}\b`);
  for (const word of [...terms.keys()].sort((a,b) => b.length-a.length)) patterns.push(escapeTerm(word));
  if (!patterns.length) return translateOne(text, route);
  const fragments = text.split(new RegExp("(" + patterns.join("|") + ")", "gu"));
  const tasks = [];
  for (let i=0; i<fragments.length; i++) {
    const part = fragments[i];
    if (i % 2) fragments[i] = terms.get(part) || part;
    else if (hasTranslatableLetter(part)) {
      const trimmed = part.trim();
      tasks.push(translateOne(trimmed, route).then(result => {
        if (!result) return false;
        fragments[i] = part.replace(trimmed, () => result);
        return true;
      }));
    }
  }
  const ok = await Promise.all(tasks);
  return ok.every(Boolean) ? fragments.join("") : null;
}

const tabActions = new Map();
const tabQueues = new Map();

function setPage(tabId, on, expectedOrigin) {
  const action = Symbol();
  tabActions.set(tabId, action);
  const prev = tabQueues.get(tabId) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => applyPage(tabId, on, expectedOrigin, action));
  tabQueues.set(tabId, next);
  return next.finally(() => {
    if (tabActions.get(tabId) === action) tabActions.delete(tabId);
    if (tabQueues.get(tabId) === next) tabQueues.delete(tabId);
  });
}

async function applyPage(tabId, on, expectedOrigin, action) {
  const key = "tab_" + tabId;
  if (!on) {
    await api.storage.session.remove(key);
    await api.tabs.sendMessage(tabId, {type:"TRANSLATE_OFF"}).catch(() => {});
    return {ok:true};
  }
  const update = await checkForUpdate(false);
  if (update.updateRequired) {
    return { ok: false, updateRequired: true, currentVersion: update.currentVersion, latestVersion: update.latestVersion, releaseUrl: update.releaseUrl };
  }
  const tab = await api.tabs.get(tabId);
  if (!/^https?:/.test(tab.url)) throw Error("Unsupported tab");
  const origin = new URL(tab.url).origin;
  if (expectedOrigin && expectedOrigin !== origin) return {ok:false};
  const {prefs = {}} = await api.storage.local.get("prefs");
  await api.scripting.executeScript({target:{tabId},files:["font.js","content.js"]});
  if (tabActions.get(tabId) !== action) return {ok:false};
  await api.storage.session.set({[key]:origin});
  if (tabActions.get(tabId) !== action) return {ok:false};
  try {
    const result = await api.tabs.sendMessage(tabId, {type:"TRANSLATE_ON", prefs, origin});
    if (!result?.active) throw Error("Page changed");
    return result;
  } catch (error) {
    if (tabActions.get(tabId) === action) await api.storage.session.remove(key);
    throw error;
  }
}

async function enabled(id, url) {
  const key = "tab_" + id;
  const value = (await api.storage.session.get(key))[key];
  return !!value && /^https?:/.test(url) && value === new URL(url).origin;
}

api.tabs.onUpdated.addListener(async (id, info, tab) => {
  if (info.status !== "complete") return;
  if (!/^https?:/.test(tab.url)) {
    await api.storage.session.remove("tab_" + id);
    return;
  }
  let origin;
  try {
    origin = new URL(tab.url).origin;
  } catch {
    await api.storage.session.remove("tab_" + id);
    return;
  }
  const site = "site:" + origin;
  if (await enabled(id,tab.url) || (await api.storage.local.get(site))[site]) {
    await setPage(id,true,origin).catch(() => {});
  } else await api.storage.session.remove("tab_" + id);
});
api.tabs.onRemoved.addListener(id => {
  tabActions.delete(id);
  tabQueues.delete(id);
  api.storage.session.remove("tab_" + id);
});

api.commands?.onCommand.addListener(async (command, tab) => {
  if (command !== "toggle") return;
  try {
    tab ||= (await api.tabs.query({currentWindow:true,active:true}))[0];
    if (!tab) return;
    await setPage(tab.id, !await enabled(tab.id,tab.url));
  } catch (err) {
    console.warn("Farsify toggle command failed:", err);
  }
});

api.runtime.onInstalled?.addListener(() => {
  const create = () => api.contextMenus?.create(
    {id:"persian",title:"ترجمهٔ انتخاب به فارسی",contexts:["selection"]},
    () => void api.runtime.lastError
  );
  if (api.contextMenus?.removeAll) api.contextMenus.removeAll(create);
  else create();
});
const MAX_SELECTION_CHARS = 10000;
api.contextMenus?.onClicked.addListener(async (info,tab) => {
  if (info.menuItemId !== "persian" || !info.selectionText || !tab || !/^https?:/.test(tab.url)) return;
  const origin = new URL(tab.url).origin;
  const id = crypto.randomUUID();
  try {
    await api.scripting.executeScript({target:{tabId:tab.id},files:["content.js"]});
    const reply = await api.tabs.sendMessage(tab.id,{type:"SELECTION_START",id,origin});
    if (!reply?.ok) return;
    const update = await checkForUpdate(false);
    if (update.updateRequired) {
      await api.tabs.sendMessage(tab.id,{type:"SELECTION",id,origin,text:`نسخهٔ جدید (v${update.latestVersion}) منتشر شده است. برای ادامهٔ استفاده افزونه را به‌روزرسانی کنید.`});
      return;
    }
    if (info.selectionText.length > MAX_SELECTION_CHARS) {
      await api.tabs.sendMessage(tab.id,{type:"SELECTION",id,origin,text:"متن انتخاب‌شده بیش از حد طولانی است."});
      return;
    }
    const {prefs = {}} = await api.storage.local.get("prefs");
    const text = await translateText(info.selectionText,!!reply.english,prefs).catch(() => null);
    await api.tabs.sendMessage(tab.id,{type:"SELECTION",id,origin,text:text || "ترجمه انجام نشد"});
  } catch {
    // The tab may have navigated or closed before the response arrived.
  }
});

async function handle(msg, sender) {
  if (!msg || typeof msg !== "object" || sender.id !== api.runtime.id) return {ok:false};
  if (msg.type !== "TRANSLATE_BATCH" && sender.url !== api.runtime.getURL("popup.html")) {
    return {ok:false};
  }
  if (msg.type === "CHECK_UPDATE") {
    return checkForUpdate(Boolean(msg.force));
  }
  if (msg.type === "FORGET_SITE") {
    const session = await api.storage.session.get(null);
    const keys = Object.keys(session).filter(k => k.startsWith("tab_") && session[k] === msg.origin);
    await Promise.all(keys.map(k => setPage(Number(k.slice(4)), false)));
    return {ok:true};
  }
  if (msg.type === "GET_STATE") {
    if (!Number.isInteger(msg.tabId)) return {ok:false};
    const tab = await api.tabs.get(msg.tabId);
    return {on:await enabled(msg.tabId,tab.url)};
  }
  if (msg.type === "SET_STATE") {
    if (!Number.isInteger(msg.tabId)) return {ok:false};
    return setPage(msg.tabId,msg.on);
  }
  if (msg.type === "TRANSLATE_BATCH") {
    if (!Array.isArray(msg.texts)) return {ok:false};
    const update = await checkForUpdate(false);
    if (update.updateRequired) {
      return {ok:false, updateRequired:true, currentVersion:update.currentVersion, latestVersion:update.latestVersion, releaseUrl:update.releaseUrl};
    }
    const {prefs = {}} = await api.storage.local.get("prefs");
    if (!sender.tab || sender.frameId !== 0 || !await enabled(sender.tab.id,sender.url)) return {ok:false};
    const translations = await Promise.all(msg.texts.map((text,i) => translateText(text,!!msg.english?.[i],prefs)));
    return {translations};
  }
  if (msg.type === "CACHE_INFO" || msg.type === "CLEAR_CACHE") {
    await loadCache();
    if (msg.type === "CLEAR_CACHE") {
      cacheEpoch++;
      clearTimeout(persistTimer);
      persistTimer = null;
      cache.clear();
      cacheBytes = 0;
      storageOp = storageOp.then(() => api.storage.local.remove([CACHE_KEY,"translation_cache"]));
      await storageOp;
    }
    return {count:cache.size,bytes:cacheBytes};
  }
  return {ok:false};
}

api.runtime.onMessage.addListener((msg, sender, respond) => {
  handle(msg, sender).then(respond, err => {
    console.warn("Farsify message error:", err);
    respond({ok:false});
  });
  return true;
});
