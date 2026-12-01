// ترجمه‌ی محتوای صفحه
(function () {
  if (window.__faTranslatorLoaded) return;
  window.__faTranslatorLoaded = true;

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA",
    "INPUT", "SVG", "CANVAS", "IFRAME", "TEMPLATE"
  ]);
  // عناصری که نباید ترجمه شوند: notranslate و آیکون‌های لیگاتوری (Material Icons)
  const SKIP_SELECTOR = [
    '[contenteditable="true"]', '[translate="no"]', ".notranslate",
    ".material-icons", ".material-icons-outlined", ".material-icons-round",
    ".material-icons-sharp", ".material-icons-two-tone", '[class*="material-symbols"]'
  ].join(",");
  // سقف‌ها با LIMITS در messages.js هماهنگ است؛ پس‌زمینه دسته‌ی بزرگ‌تر را رد می‌کند
  const BATCH_NODES = 12;
  const BATCH_CHARS = 1200;
  const MAX_NODE_CHARS = 20000; // نود متنی بزرگ‌تر (بسیار نادر) ترجمه نمی‌شود
  const OBSERVE_DEBOUNCE_MS = 600;
  // نودی که صفحه مدام بازنویسی می‌کند (ساعت، شمارنده، «۵ ثانیه پیش») بعد از این تعداد ترجمه رها می‌شود
  // تا سهمیه‌ی سرویس ترجمه هر ۶۰۰ میلی‌ثانیه مصرف نشود
  const MAX_TRANSLATIONS_PER_NODE = 8;

  // node -> متن اصلی. WeakMap است تا نودهایی که صفحه حذف می‌کند (SPA، اسکرول بی‌نهایت) در حافظه
  // نمانند؛ برای بازگرداندن، نودها از روی عناصر [fa-trans-applied] داخل صفحه پیدا می‌شوند.
  const originalTexts = new WeakMap();
  const translatedValue = new WeakMap(); // node -> مقداری که خودمان نوشتیم
  const inFlight = new WeakSet();       // نودهایی که درخواست ترجمه‌شان در جریان است
  let timesTranslated = new WeakMap(); // node -> چند بار ترجمه شده (از آخرین روشن شدن)

  let active = false;
  let generation = 0; // با هر خاموش/روشن شدن زیاد می‌شود تا پاسخ‌های قدیمی اعمال نشوند
  let observer = null;
  let debounceTimer = null;
  const pendingRoots = new Set();

  function isAlreadyTranslated(node) {
    return translatedValue.has(node) && translatedValue.get(node) === node.nodeValue;
  }

  function acceptTextNode(node) {
    const parent = node.parentElement;
    if (!parent) return false;
    if (SKIP_TAGS.has(parent.tagName)) return false;
    if (parent.closest(SKIP_SELECTOR)) return false;
    if (inFlight.has(node) || isAlreadyTranslated(node)) return false;
    if ((timesTranslated.get(node) || 0) >= MAX_TRANSLATIONS_PER_NODE) return false;
    const t = node.nodeValue.trim();
    if (!t || !/[A-Za-z\u00C0-\u024F]/.test(t)) return false; // فقط متن دارای حروف لاتین
    if (t.length > MAX_NODE_CHARS) return false;
    return true;
  }

  function collectNodes(root) {
    if (!root) return [];
    if (root.nodeType === Node.TEXT_NODE) return acceptTextNode(root) ? [root] : [];
    if (root.nodeType !== Node.ELEMENT_NODE) return [];
    if (SKIP_TAGS.has(root.tagName)) return [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return acceptTextNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    return nodes;
  }

  // ترجمه‌ی نودهای داده‌شده؛ خروجی: { total, translated, failed }
  async function translateNodes(nodes) {
    const gen = generation;
    const stats = { total: 0, translated: 0, failed: 0, code: null };
    let batch = [];
    let batchChars = 0;

    const flush = async () => {
      if (!batch.length) return;
      const current = batch;
      const texts = current.map(n => n.nodeValue.trim());
      batch = [];
      batchChars = 0;
      let resp;
      try {
        resp = await chrome.runtime.sendMessage({ type: "TRANSLATE_BATCH", texts });
      } finally {
        current.forEach(n => inFlight.delete(n));
      }
      if (gen !== generation || !active) return; // در این فاصله خاموش شده
      const translations = (resp && resp.translations) || [];
      // کد خطای پس‌زمینه (RATE_LIMITED، TIMEOUT، ...) برای متن‌هایی که ترجمه نشدند
      const batchCode = !resp ? "NO_RESPONSE" : (resp.error || "TRANSLATION_FAILED");
      current.forEach((node, i) => {
        // اگر صفحه در این فاصله نود را حذف کرده یا متنش را عوض کرده، دست نمی‌زنیم و آن را
        // در آمار هم نمی‌شماریم (نه ترجمه شده و نه خطا بوده؛ متن تازه را observer می‌فرستد)
        if (!node.isConnected || node.nodeValue.trim() !== texts[i]) return;
        stats.total++;
        const raw = translations[i];
        const t = typeof raw === "string" ? raw.trim() : "";
        if (!t) {
          stats.failed++;
          if (!stats.code) stats.code = batchCode;
          return;
        }
        // متن فعلی نود همان متن صفحه است (فقط نودهایی که ترجمه‌ی ما را ندارند فرستاده می‌شوند)؛
        // اگر صفحه بعد از ترجمه‌ی قبلی متن را عوض کرده باشد، متن تازه جایگزین نسخه‌ی قدیمی می‌شود
        originalTexts.set(node, node.nodeValue);
        timesTranslated.set(node, (timesTranslated.get(node) || 0) + 1);
        // فاصله‌های ابتدا و انتهای متن اصلی (از جمله NBSP و خط جدید) دقیقاً حفظ می‌شوند تا مرز
        // کلمه‌ها با عناصر درون‌خطی کناری (لینک، bold و ...) همان‌طور که در صفحه بود بماند
        const [, lead, , trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(node.nodeValue);
        const value = lead + t + trail;
        translatedValue.set(node, value);
        node.nodeValue = value;
        const p = node.parentElement;
        if (p) p.setAttribute("fa-trans-applied", "");
        stats.translated++;
      });
    };

    for (const node of nodes) {
      if (gen !== generation || !active) break;
      if (inFlight.has(node) || isAlreadyTranslated(node)) continue;
      inFlight.add(node);
      batch.push(node);
      batchChars += node.nodeValue.length;
      if (batch.length >= BATCH_NODES || batchChars >= BATCH_CHARS) await flush();
    }
    if (gen === generation && active) {
      await flush();
    } else {
      batch.forEach(n => inFlight.delete(n));
    }
    return stats;
  }

  function translateAll() {
    return translateNodes(collectNodes(document.body));
  }

  // ---- ترجمه‌ی محتوای تازه (SPA، اسکرول بی‌نهایت و ...) ----
  function processPending() {
    debounceTimer = null;
    if (!active) { pendingRoots.clear(); return; }
    const nodes = [];
    for (const root of pendingRoots) {
      if (root.isConnected) nodes.push(...collectNodes(root));
    }
    pendingRoots.clear();
    if (nodes.length) translateNodes([...new Set(nodes)]).catch(console.error);
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "childList") {
          m.addedNodes.forEach(n => pendingRoots.add(n));
        } else if (m.type === "characterData") {
          // تغییرات خودمان (نوشتن ترجمه) نادیده گرفته می‌شوند
          if (!isAlreadyTranslated(m.target)) pendingRoots.add(m.target);
        }
      }
      if (pendingRoots.size && !debounceTimer) {
        debounceTimer = setTimeout(processPending, OBSERVE_DEBOUNCE_MS);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function stopObserver() {
    if (observer) observer.disconnect();
    observer = null;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = null;
    pendingRoots.clear();
  }

  function restoreAll() {
    document.querySelectorAll("[fa-trans-applied]").forEach((el) => {
      for (const node of el.childNodes) {
        // فقط نودهایی که هنوز ترجمه‌ی ما را دارند برمی‌گردند
        if (node.nodeType === Node.TEXT_NODE && isAlreadyTranslated(node) && originalTexts.has(node)) {
          node.nodeValue = originalTexts.get(node);
          translatedValue.delete(node);
          originalTexts.delete(node);
        }
      }
      el.removeAttribute("fa-trans-applied");
    });
    document.documentElement.removeAttribute("fa-trans");
  }

  let fullRun = null; // ترجمه‌ی کامل صفحه که در جریان است

  async function turnOn() {
    if (!active) {
      active = true;
      generation++;
    }
    document.documentElement.setAttribute("fa-trans", "on");
    startObserver();
    const previous = fullRun;
    const run = translateAll();
    fullRun = run;
    try {
      // اگر ترجمه‌ی قبلی هنوز در جریان است، منتظر آن هم بمانیم تا گزارش درست باشد
      const results = await Promise.all([previous ? previous.catch(() => null) : null, run]);
      return results.filter(Boolean).reduce((a, b) => ({
        total: a.total + b.total,
        translated: a.translated + b.translated,
        failed: a.failed + b.failed,
        code: a.code || b.code
      }), { total: 0, translated: 0, failed: 0, code: null });
    } finally {
      if (fullRun === run) fullRun = null;
    }
  }

  function turnOff() {
    active = false;
    generation++;
    timesTranslated = new WeakMap();
    stopObserver();
    restoreAll();
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "TRANSLATE_ON") {
      // پایان ترجمه به background (و از آنجا به popup) گزارش می‌شود
      turnOn().then((stats) => {
        // اگر متنی برای ترجمه بود ولی هیچ‌کدام ترجمه نشد، یعنی خطا
        const ok = stats.total === 0 || stats.translated > 0;
        const { code, ...counts } = stats;
        // code فقط وقتی متنی ترجمه نشده: دلیل آن برای نمایش در پاپ‌آپ
        sendResponse(stats.failed > 0 ? { ok, ...counts, code } : { ok, ...counts });
      }).catch((e) => {
        console.error(e);
        // پس‌زمینه‌ی افزونه در دسترس نبود (مثلاً افزونه به‌روز یا دوباره بارگذاری شده)
        sendResponse({ ok: false, code: "EXTENSION_ERROR", error: String(e && e.message || e) });
      });
      return true; // پاسخ async
    } else if (msg.type === "TRANSLATE_OFF") {
      turnOff();
      sendResponse({ ok: true });
    }
  });
})();
