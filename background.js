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

async function localTranslate(q) {
  const response = await fetch("http://127.0.0.1:5000/translate", {
    method: "POST", headers: {"Content-Type":"application/json"},
    body: JSON.stringify({q, source:"auto", target:"fa", format:"text"}),
    signal: AbortSignal.timeout(30000)
  });
  const result = await response.json();
  if (!response.ok || !result.translatedText?.trim()) throw Error("Local translation failed");
  return result.translatedText;
}

function routeKey(route) {
  return typeof route === "string" ? route + ":" : route ? "en:" : "auto:";
}

async function requestChunk(body, english) {
  if (available > 0) available--;
  else await new Promise(resolve => waiting.push(resolve));
  try {
    if (english === "local") return await localTranslate(body);
    if (english === "memory") return await myMemory(body);
    if (english) return await myMemory(body).catch(() => google(body));
    return await google(body);
  } finally {
    if (waiting.length) waiting.shift()();
    else available++;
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
  if (epoch === cacheEpoch) cacheSet(key, result);
  return result;
}

async function translateText(text, english, prefs) {
  const route = ["local","memory"].includes(prefs.engine) ? prefs.engine : prefs.engine !== "google" && english;
  const terms = new Map();
  for (const line of (prefs.terms || "").split("\n")) {
    const [word, meaning] = line.split("=").map(v => v.trim());
    if (word && meaning) terms.set(word, meaning);
  }
  const patterns = [...terms.keys()].sort((a,b) => b.length-a.length)
    .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (prefs.code) patterns.push(String.raw`https?://\S+|\b\w+(?:\.\w+)+\b|\b\w+\(\)|\b\w+_\w+\b|\b[a-z]+[A-Z]\w*\b|\b[A-Z]{2,}\b`);
  if (!patterns.length) return translateOne(text, route);
  const fragments = text.split(new RegExp("(" + patterns.join("|") + ")", "gu"));
  for (let i=0; i<fragments.length; i++) {
    const part = fragments[i];
    if (i % 2) fragments[i] = terms.get(part) || part;
    else if (/\p{L}/u.test(part)) {
      const result = await translateOne(part.trim(), route);
      if (!result) return null;
      fragments[i] = part.replace(part.trim(), () => result);
    }
  }
  return fragments.join("");
}

async function setPage(tabId, on) {
  const key = "tab_" + tabId;
  if (!on) {
    await api.storage.session.remove(key);
    await api.tabs.sendMessage(tabId, {type:"TRANSLATE_OFF"}).catch(() => {});
    return {ok:true};
  }
  const tab = await api.tabs.get(tabId);
  if (!/^https?:/.test(tab.url)) throw Error("Unsupported tab");
  const {prefs = {}} = await api.storage.local.get("prefs");
  await api.scripting.executeScript({target:{tabId},files:["font.js","content.js"]});
  await api.storage.session.set({[key]:new URL(tab.url).origin});
  return api.tabs.sendMessage(tabId, {type:"TRANSLATE_ON", prefs});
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
  const site = "site:" + new URL(tab.url).origin;
  if (await enabled(id,tab.url) || (await api.storage.local.get(site))[site]) {
    await setPage(id,true).catch(() => {});
  } else await api.storage.session.remove("tab_" + id);
});
api.tabs.onRemoved.addListener(id => api.storage.session.remove("tab_" + id));

api.commands?.onCommand.addListener(async (command, tab) => {
  if (command !== "toggle") return;
  tab ||= (await api.tabs.query({currentWindow:true,active:true}))[0];
  await setPage(tab.id, !await enabled(tab.id,tab.url)).catch(() => {});
});

api.runtime.onInstalled?.addListener(() => {
  api.contextMenus.create({id:"persian",title:"ترجمهٔ انتخاب به فارسی",contexts:["selection"]});
});
api.contextMenus?.onClicked.addListener(async (info,tab) => {
  if (info.menuItemId !== "persian" || !info.selectionText) return;
  const {prefs = {}} = await api.storage.local.get("prefs");
  await api.scripting.executeScript({target:{tabId:tab.id},files:["content.js"]});
  await api.tabs.sendMessage(tab.id,{type:"SELECTION",text:"در حال ترجمه…"});
  const text = await translateText(info.selectionText,false,prefs);
  await api.tabs.sendMessage(tab.id,{type:"SELECTION",text:text || "ترجمه انجام نشد"});
});

async function handle(msg) {
  if (msg.type === "GET_STATE") {
    const tab = await api.tabs.get(msg.tabId);
    return {on:await enabled(msg.tabId,tab.url)};
  }
  if (msg.type === "SET_STATE") return setPage(msg.tabId,msg.on);
  if (msg.type === "TRANSLATE_BATCH") {
    const {prefs = {}} = await api.storage.local.get("prefs");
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
      await api.storage.local.remove([CACHE_KEY,"translation_cache"]);
    }
    return {count:cache.size,bytes:cache.size ? new TextEncoder().encode(JSON.stringify(Object.fromEntries(cache))).length : 0};
  }
}

api.runtime.onMessage.addListener((msg, sender, respond) => {
  handle(msg).then(respond, () => respond({ok:false}));
  return true;
});
