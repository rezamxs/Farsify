// پیام‌های رسیده به پس‌زمینه: اعتبارسنجی فرستنده و محتوا، سپس ارجاع به Translator یا TabSession
// Messages module. Interface: createMessageHandler({ translator, tabSession, extensionId })
//   handle(msg, sender) -> Promise<answer> for a known, valid message; undefined otherwise
//                          (the listener then returns false and the channel closes at once).
// TRANSLATE_BATCH must come from a content script of this extension running in a tab, with an
// array of 1..MAX_TEXTS strings, none longer than MAX_TEXT_CHARS and MAX_TOTAL_CHARS in all;
// anything else is answered with { translations: [], error: "INVALID_REQUEST" } and never reaches
// the translation services. GET_STATE / SET_STATE must come from the popup (an extension page,
// not a tab) with a numeric tabId.
(function (root) {
  // باید با BATCH_NODES و MAX_NODE_CHARS در content.js یکی باشد (تست آن را بررسی می‌کند)
  const LIMITS = Object.freeze({
    MAX_TEXTS: 12,
    MAX_TEXT_CHARS: 20000,
    MAX_TOTAL_CHARS: 24000 // < 1200 (BATCH_CHARS) + 20000 + حاشیه
  });

  function fromThisExtension(sender, extensionId) {
    return !!sender && (!extensionId || sender.id === extensionId);
  }

  function isValidBatch(texts) {
    if (!Array.isArray(texts) || texts.length < 1 || texts.length > LIMITS.MAX_TEXTS) return false;
    let total = 0;
    for (const t of texts) {
      if (typeof t !== "string" || !t || t.length > LIMITS.MAX_TEXT_CHARS) return false;
      total += t.length;
    }
    return total <= LIMITS.MAX_TOTAL_CHARS;
  }

  function createMessageHandler({ translator, tabSession, extensionId }) {
    function handle(msg, sender) {
      if (!msg || typeof msg !== "object" || !fromThisExtension(sender, extensionId)) return undefined;
      const fromTab = !!(sender.tab && typeof sender.tab.id === "number");
      switch (msg.type) {
        case "TRANSLATE_BATCH":
          if (!fromTab || !isValidBatch(msg.texts)) {
            return Promise.resolve({ translations: [], error: "INVALID_REQUEST" });
          }
          return translator.translateBatchDetailed(msg.texts);
        case "GET_STATE":
          if (fromTab || typeof msg.tabId !== "number") return undefined;
          return tabSession.getState(msg.tabId);
        case "SET_STATE":
          if (fromTab || typeof msg.tabId !== "number") return undefined;
          return tabSession.setOn(msg.tabId, !!msg.on);
        default:
          return undefined;
      }
    }
    return { handle };
  }

  const api = { createMessageHandler, LIMITS };
  root.FarsifyMessages = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
