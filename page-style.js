// استایل صفحه‌ی ترجمه‌شده: فونت وزیرمتن + راست‌چین کردن متن‌های ترجمه‌شده
// PageStyle module. Interface: pageCss(getURL) -> CSS string
// The background inserts it with chrome.scripting.insertCSS (see tab-session.js) instead of a
// <style> element in the page: a stylesheet inserted by the browser is not subject to the
// page's Content-Security-Policy style-src, in Chrome and in Firefox. The font files are inside
// the extension (fonts/, OFL) and listed in web_accessible_resources so the page can load them;
// a page whose CSP font-src does not allow extension URLs may still block the font itself, in
// which case the text falls back to Tahoma but stays right-to-left.
(function (root) {
  const FONT_FILES = { 400: "fonts/Vazirmatn-Regular.woff2", 700: "fonts/Vazirmatn-Bold.woff2" };

  function pageCss(getURL) {
    const faces = Object.entries(FONT_FILES).map(([weight, file]) => `
@font-face {
  font-family: 'VazirmatnExt';
  src: url('${getURL(file)}') format('woff2');
  font-weight: ${weight};
  font-display: swap;
}`).join("");
    // فونت و ارتفاع خط فقط روی عناصری که متنشان ترجمه شده اعمال می‌شود تا فونت‌های آیکون
    // (Font Awesome، Material Icons) و چیدمان صفحه خراب نشوند، و فقط متن‌های ترجمه‌شده
    // راست‌چین می‌شوند، نه چیدمان صفحه. با خاموش شدن ترجمه (حذف fa-trans) بی‌اثر می‌شود.
    return faces + `
html[fa-trans="on"] [fa-trans-applied] {
  font-family: 'VazirmatnExt', 'Vazirmatn', Tahoma, sans-serif !important;
  line-height: 1.9 !important;
  direction: rtl !important;
  unicode-bidi: isolate !important;
  text-align: start !important;
}
`;
  }

  const api = { pageCss, FONT_FILES };
  root.FarsifyPageStyle = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
