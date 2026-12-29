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
    "code, pre, svg, kbd, samp, var, math, [contenteditable]:not([contenteditable=false])", '[translate="no"]', ".notranslate",
    ".material-icons", ".material-icons-outlined", ".material-icons-round",
    ".material-icons-sharp", ".material-icons-two-tone", '[class*="material-symbols"]'
  ].join(",");
  const BATCH_NODES = 3;
  const BATCH_CHARS = 1200;
  const OBSERVE_DEBOUNCE_MS = 150;

  const originalTexts = new WeakMap();
  const translatedValue = new WeakMap(); // node -> مقداری که خودمان نوشتیم
  let inFlight = new WeakSet();       // نودهایی که درخواست ترجمه‌شان در جریان است

  let prefs = {};
  let card;
  let pinned = false;
  let selectionId;

  function dismiss() {
    selectionId = undefined;
    card?.remove();
    card = null;
    pinned = false;
  }

  function showCard(text, rect) {
    dismiss();
    pinned = !rect;
    card = document.createElement("div");
    card.setAttribute("data-farsify-card", "");
    card.style.cssText = "all:initial;position:fixed;z-index:2147483647;max-width:min(390px,90vw);";
    const shadow = card.attachShadow({mode:"closed"});
    const box = document.createElement("div");
    box.dir = "auto";
    box.style.cssText = "background:#172026;color:#F1F4F3;border:1px solid #2A3A40;padding:12px 16px;border-radius:12px;font:14px/1.75 Vazirmatn,VazirmatnExt,'Segoe UI',Tahoma,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,0.28);white-space:pre-wrap;overflow-wrap:anywhere;max-height:45vh;overflow:auto";
    if (pinned) {
      const close = document.createElement("button");
      close.textContent = "×";
      close.setAttribute("aria-label","بستن");
      close.style.cssText = "float:left;margin-right:10px;width:24px;height:24px;line-height:22px;text-align:center;color:#98A6AE;background:rgba(255,255,255,0.06);border:0;border-radius:6px;cursor:pointer;font-size:17px";
      close.onmouseenter = () => { close.style.color = "#FFFFFF"; close.style.background = "rgba(56,178,166,0.28)"; };
      close.onmouseleave = () => { close.style.color = "#98A6AE"; close.style.background = "rgba(255,255,255,0.06)"; };
      close.onclick = dismiss;
      box.append(close);
      card.style.right = "16px";
      card.style.bottom = "16px";
    } else {
      card.style.pointerEvents = "none";
    }
    box.append(document.createTextNode(text));
    shadow.append(box);
    document.documentElement.append(card);
    if (rect) {
      card.style.left = Math.max(4,Math.min(rect.left,innerWidth-card.offsetWidth-8)) + "px";
      card.style.top = Math.max(4,Math.min(rect.bottom+5,innerHeight-card.offsetHeight-8)) + "px";
    }
  }

  document.addEventListener("mouseover", event => {
    if (!active || pinned || prefs.hover === false || prefs.dual) return;
    const target = event.target.closest?.("[fa-trans-applied]");
    if (!target) return;
    const text = [...target.childNodes].filter(isAlreadyTranslated).map(n => originalTexts.get(n)).join(" ");
    if (text) showCard(text, target.getBoundingClientRect());
  });
  document.addEventListener("mouseout", event => {
    if (!pinned && card) {
      const from = event.target?.closest?.("[fa-trans-applied]");
      if (!from || !(event.relatedTarget instanceof Node && from.contains(event.relatedTarget))) dismiss();
    }
  });
  document.addEventListener("keydown", event => { if (event.key === "Escape") dismiss(); });

  function applyStyle() {
    const root = document.documentElement.style;
    root.setProperty("--farsify-font",prefs.font || "VazirmatnExt");
    root.setProperty("--farsify-size",Number(prefs.size) ? Number(prefs.size) + "px" : "revert");
    root.setProperty("--farsify-weight",prefs.weight || "inherit");
    root.setProperty("--farsify-spacing",prefs.spacing || "1.9");
    document.documentElement.toggleAttribute("data-farsify-size",!!Number(prefs.size));
    document.documentElement.toggleAttribute("data-farsify-weight",!!Number(prefs.weight));
    document.documentElement.toggleAttribute("data-farsify-dual",!!prefs.dual);
  }

  let active = false;
  let generation = 0; // با هر خاموش/روشن شدن زیاد می‌شود تا پاسخ‌های قدیمی اعمال نشوند
  let observer = null;
  let debounceTimer = null;
  const pendingRoots = new Set();

  function isAlreadyTranslated(node) {
    return translatedValue.has(node) && translatedValue.get(node) === node.nodeValue;
  }

  function hasTranslatableLetter(text) {
    return /\p{L}/u.test(text.replace(/\p{Script=Arabic}+/gu, ""));
  }

  function boxElement(el) {
    let cur = el;
    while (cur && cur.parentElement && getComputedStyle(cur).display === "contents") {
      cur = cur.parentElement;
    }
    return cur;
  }

  function isParentVisible(parent, visCache) {
    if (visCache?.has(parent)) return visCache.get(parent);
    const style = getComputedStyle(parent);
    let visible = style.visibility === "visible";
    if (visible) {
      const box = style.display === "contents" ? boxElement(parent) : parent;
      visible = !!box && box.getClientRects().length > 0;
    }
    visCache?.set(parent, visible);
    return visible;
  }

  function acceptTextNode(node, visCache) {
    const parent = node.parentElement;
    if (!parent) return false;
    if (SKIP_TAGS.has(parent.tagName)) return false;
    if (parent.closest(SKIP_SELECTOR) || parent.isContentEditable) return false;
    if (parent.closest("[hidden], [inert], [aria-hidden=true], select, option")) return false;
    if (!isParentVisible(parent, visCache)) return false;
    if (inFlight.has(node) || isAlreadyTranslated(node)) return false;
    const t = node.nodeValue.trim();
    if (!t || !hasTranslatableLetter(t)) return false;
    return true;
  }

  function collectNodes(root) {
    if (!root) return [];
    const visCache = new Map();
    if (root.nodeType === Node.TEXT_NODE) return acceptTextNode(root, visCache) ? [root] : [];
    if (root.nodeType !== Node.ELEMENT_NODE) return [];
    if (SKIP_TAGS.has(root.tagName)) return [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return acceptTextNode(node, visCache) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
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
        if (!node.isConnected || !acceptTextNode(node)) return;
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
        const value = prefs.dual
          ? "\u2068" + node.nodeValue + "\u2069  —  \u2067" + t + "\u2069"
          : node.nodeValue.replace(texts[i], () => t);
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
  const observed = new Map();
  let progress = { total: 0, done: 0, failed: 0 };

  function schedule(nodes) {
    const visible = [];
    const positions = new Map();
    for (const node of nodes) {
      const parent = node.parentElement;
      if (!parent || !node.isConnected) continue;
      const host = boxElement(parent);
      if (!positions.has(host)) {
        const rect = host.getBoundingClientRect();
        const inside = rect.bottom > 0 && rect.top < innerHeight &&
          rect.right > 0 && rect.left < innerWidth;
        positions.set(host, inside);
        if (!inside && !observed.has(host)) {
          observed.set(host, new Set());
          viewport.observe(host);
        }
      }
      if (positions.get(host)) visible.push(node);
      else observed.get(host).add(parent);
    }
    return translateNodes(visible);
  }

  function watchViewport() {
    const gen = generation;
    observed.clear();
    viewport = new IntersectionObserver(entries => {
      if (!active || gen !== generation) return;
      const ready = [];
      const visCache = new Map();
      for (const {target, isIntersecting} of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        const parents = observed.get(target);
        observed.delete(target);
        viewport.unobserve(target);
        if (!parents) continue;
        for (const p of parents) {
          if (!p.isConnected) continue;
          for (const node of p.childNodes) {
            if (node.nodeType === Node.TEXT_NODE && acceptTextNode(node, visCache)) ready.push(node);
          }
        }
      }
      if (ready.length) translateNodes(ready).catch(console.error);
    }, { rootMargin: "200px 0px" });
  }

  // ---- ترجمه‌ی محتوای تازه (SPA، اسکرول بی‌نهایت و ...) ----
  let streamDeadline;
  function processPending() {
    clearTimeout(streamDeadline);
    clearTimeout(debounceTimer);
    streamDeadline = null;
    debounceTimer = null;
    if (!active) { pendingRoots.clear(); return; }
    const nodes = [];
    for (const root of pendingRoots) {
      if (root.isConnected) {
        for (const node of collectNodes(root)) nodes.push(node);
      }
    }
    pendingRoots.clear();
    if (nodes.length) schedule([...new Set(nodes)]).catch(console.error);
  }

  function queueRoot(root) {
    pendingRoots.add(root);
    if (prefs.stream && !streamDeadline) streamDeadline = setTimeout(processPending, 4500);
    if (prefs.stream) clearTimeout(debounceTimer);
    if (prefs.stream || !debounceTimer) {
      debounceTimer = setTimeout(processPending, prefs.stream ? 1100 : OBSERVE_DEBOUNCE_MS);
    }
  }

  function restoreTree(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = root;
    while (node) {
      if (isAlreadyTranslated(node)) {
        const parent = node.parentElement;
        node.nodeValue = originalTexts.get(node);
        originalTexts.delete(node);
        translatedValue.delete(node);
        if (parent && ![...parent.childNodes].some(isAlreadyTranslated)) {
          parent.removeAttribute("fa-trans-applied");
        }
      } else {
        originalTexts.delete(node);
        translatedValue.delete(node);
      }
      node = walker.nextNode();
    }
  }

  function pruneObserved() {
    for (const el of observed.keys()) {
      if (!el.isConnected) {
        viewport?.unobserve(el);
        observed.delete(el);
      }
    }
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      let removedAny = false;
      for (const m of mutations) {
        if (m.type === "attributes") {
          queueRoot(m.target);
        } else if (m.type === "childList") {
          m.removedNodes.forEach(node => {
            if (!node.isConnected) {
              removedAny = true;
              restoreTree(node);
            }
          });
          m.addedNodes.forEach(queueRoot);
        } else if (m.type === "characterData") {
          // تغییرات خودمان (نوشتن ترجمه) نادیده گرفته می‌شوند
          if (!isAlreadyTranslated(m.target)) queueRoot(m.target);
        }
      }
      if (removedAny) pruneObserved();
    });
    observer.observe(document.body, {
      childList:true, subtree:true, characterData:true, attributes:true,
      attributeFilter:["hidden","inert","aria-hidden","open","contenteditable","translate"]
    });
  }

  function stopObserver() {
    if (observer) observer.disconnect();
    observer = null;
    clearTimeout(streamDeadline);
    streamDeadline = null;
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
    fullRun = null;
    generation++;
    inFlight = new WeakSet();
    dismiss();
    for (const key of ["font","size","weight","spacing"]) {
      document.documentElement.style.removeProperty("--farsify-" + key);
    }
    document.documentElement.removeAttribute("data-farsify-size");
    document.documentElement.removeAttribute("data-farsify-weight");
    document.documentElement.removeAttribute("data-farsify-dual");
    observed.clear();
    viewport?.disconnect();
    stopObserver();
    restoreAll();
  }

  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.origin && msg.origin !== location.origin) {
      sendResponse({ok:false});
    } else if (msg.type === "SELECTION_START") {
      showCard("در حال ترجمه…");
      selectionId = msg.id;
      const sel = globalThis.getSelection?.();
      const anchor = sel?.anchorNode;
      const el = anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement;
      const lang = el?.closest?.("[lang]")?.getAttribute("lang") || document.documentElement?.getAttribute("lang") || "";
      sendResponse({ok:true, english:/^en(?:-|$)/i.test(lang.trim())});
    } else if (msg.type === "SELECTION") {
      if (selectionId && msg.id === selectionId) showCard(msg.text);
      sendResponse({ok:true});
    } else if (msg.type === "GET_PROGRESS") {
      sendResponse({ active, ...progress });
    } else if (msg.type === "TRANSLATE_ON") {
      prefs = msg.prefs || {};
      applyStyle();
      // پایان ترجمه به background (و از آنجا به popup) گزارش می‌شود
      turnOn().then((stats) => {
        // اگر متنی برای ترجمه بود ولی هیچ‌کدام ترجمه نشد، یعنی خطا
        const ok = stats.total === 0 || stats.translated > 0;
        sendResponse({ ok, active, ...stats });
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
