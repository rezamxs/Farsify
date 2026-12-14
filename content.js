// ترجمه‌ی محتوای صفحه
(function () {
  if (window.__faTranslatorLoaded) return;
  window.__faTranslatorLoaded = true;

  const api = globalThis.browser ?? chrome;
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
  const BATCH_NODES = 3;
  const BATCH_CHARS = 1200;
  const OBSERVE_DEBOUNCE_MS = 150;

  const originalTexts = new WeakMap();
  const translatedValue = new WeakMap(); // node -> مقداری که خودمان نوشتیم
  let inFlight = new WeakSet();       // نودهایی که درخواست ترجمه‌شان در جریان است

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
    const t = node.nodeValue.trim();
    if (!t || !/[A-Za-z\u00C0-\u024F]/.test(t)) return false; // فقط متن دارای حروف لاتین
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
    const requests = inFlight;
    const stats = { total: 0, translated: 0, failed: 0 };
    const counters = progress;
    counters.total += nodes.length;
    let cursor = 0;

    async function translateNextBatch() {
      const current = [];
      let chars = 0;
      while (cursor < nodes.length && current.length < BATCH_NODES && chars < BATCH_CHARS) {
        const node = nodes[cursor++];
        if (!node.isConnected || !acceptTextNode(node)) {
          counters.done++;
          continue;
        }
        requests.add(node);
        current.push(node);
        chars += node.nodeValue.length;
      }
      if (!current.length) return;
      const texts = current.map(n => n.nodeValue.trim());
      let resp;
      try {
        const english = current.map(node => {
          const lang = node.parentElement?.closest("[lang]")?.getAttribute("lang") || "";
          return /^en(?:-|$)/i.test(lang.trim());
        });
        resp = await api.runtime.sendMessage({ type: "TRANSLATE_BATCH", texts, english });
      } catch {
        resp = null;
      } finally {
        counters.done += current.length;
        current.forEach(n => requests.delete(n));
      }
      if (gen !== generation || !active) return; // در این فاصله خاموش شده
      const translations = (resp && resp.translations) || [];
      current.forEach((node, i) => {
        stats.total++;
        const t = translations[i];
        // اگر صفحه در این فاصله متن نود را عوض کرده، دست نمی‌زنیم
        if (!node.isConnected) return;
        if (node.nodeValue.trim() !== texts[i]) {
          queueRoot(node);
          return;
        }
        if (!t) {
          stats.failed++;
          counters.failed++;
          return;
        }
        originalTexts.set(node, node.nodeValue);
        const value = " " + t + " ";
        translatedValue.set(node, value);
        node.nodeValue = value;
        const p = node.parentElement;
        if (p) p.setAttribute("fa-trans-applied", "");
        stats.translated++;
      });
    }

    // Render completed groups without waiting for the slowest group on the page.
    async function worker() {
      while (active && gen === generation && cursor < nodes.length) {
        await translateNextBatch();
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    return stats;
  }

  let viewport;
  let progress = { total: 0, done: 0, failed: 0 };

  function schedule(nodes) {
    const visible = [];
    const positions = new Map();
    for (const node of nodes) {
      const parent = node.parentElement;
      if (!parent || !node.isConnected) continue;
      if (!positions.has(parent)) {
        const rect = parent.getBoundingClientRect();
        const inside = rect.bottom > 0 && rect.top < innerHeight &&
          rect.right > 0 && rect.left < innerWidth;
        positions.set(parent, inside);
        if (!inside) viewport.observe(parent);
      }
      if (positions.get(parent)) visible.push(node);
    }
    return translateNodes(visible);
  }

  function watchViewport() {
    const gen = generation;
    viewport = new IntersectionObserver(entries => {
      if (!active || gen !== generation) return;
      const ready = [];
      for (const {target, isIntersecting} of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        viewport.unobserve(target);
        for (const node of target.childNodes) {
          if (node.nodeType === Node.TEXT_NODE && acceptTextNode(node)) ready.push(node);
        }
      }
      if (ready.length) translateNodes(ready).catch(console.error);
    }, { rootMargin: "200px 0px" });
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
    if (nodes.length) schedule([...new Set(nodes)]).catch(console.error);
  }

  function queueRoot(root) {
    pendingRoots.add(root);
    if (!debounceTimer) debounceTimer = setTimeout(processPending, OBSERVE_DEBOUNCE_MS);
  }

  function restoreTree(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = root;
    while (node) {
      if (isAlreadyTranslated(node)) {
        node.nodeValue = originalTexts.get(node);
        node.parentElement?.removeAttribute("fa-trans-applied");
      }
      originalTexts.delete(node);
      translatedValue.delete(node);
      node = walker.nextNode();
    }
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "childList") {
          m.removedNodes.forEach(node => {
            if (!node.isConnected) {
              if (node.nodeType === Node.ELEMENT_NODE) {
                viewport.unobserve(node);
                node.querySelectorAll("*").forEach(el => viewport.unobserve(el));
              }
              restoreTree(node);
            }
          });
          m.addedNodes.forEach(queueRoot);
        } else if (m.type === "characterData") {
          // تغییرات خودمان (نوشتن ترجمه) نادیده گرفته می‌شوند
          if (!isAlreadyTranslated(m.target)) queueRoot(m.target);
        }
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
    restoreTree(document);
    document.querySelectorAll("[fa-trans-applied]").forEach(el => el.removeAttribute("fa-trans-applied"));
    document.documentElement.removeAttribute("fa-trans");
  }

  let fullRun = null; // ترجمه‌ی کامل صفحه که در جریان است

  async function turnOn() {
    if (!active) {
      active = true;
      generation++;
      progress = { total: 0, done: 0, failed: 0 };
      watchViewport();
    }
    document.documentElement.setAttribute("fa-trans", "on");
    startObserver();
    const previous = fullRun;
    const run = schedule(collectNodes(document.body));
    fullRun = run;
    try {
      // اگر ترجمه‌ی قبلی هنوز در جریان است، منتظر آن هم بمانیم تا گزارش درست باشد
      const results = await Promise.all([previous ? previous.catch(() => null) : null, run]);
      return results.filter(Boolean).reduce((a, b) => ({
        total: a.total + b.total,
        translated: a.translated + b.translated,
        failed: a.failed + b.failed
      }), { total: 0, translated: 0, failed: 0 });
    } finally {
      if (fullRun === run) fullRun = null;
    }
  }

  function turnOff() {
    active = false;
    generation++;
    inFlight = new WeakSet();
    viewport?.disconnect();
    stopObserver();
    restoreAll();
  }

  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "GET_PROGRESS") {
      sendResponse({ active, ...progress });
    } else if (msg.type === "TRANSLATE_ON") {
      // پایان ترجمه به background (و از آنجا به popup) گزارش می‌شود
      turnOn().then((stats) => {
        // اگر متنی برای ترجمه بود ولی هیچ‌کدام ترجمه نشد، یعنی خطا
        const ok = stats.total === 0 || stats.translated > 0;
        sendResponse({ ok, ...stats });
      }).catch((e) => {
        console.error(e);
        sendResponse({ ok: false, error: String(e && e.message || e) });
      });
      return true; // پاسخ async
    } else if (msg.type === "TRANSLATE_OFF") {
      turnOff();
      sendResponse({ ok: true });
    }
  });
})();
