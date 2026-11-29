// فونت وزیرمتن + استایل فارسی
// فونت داخل خود افزونه است (fonts/، مجوز OFL) و از CDN بارگذاری نمی‌شود؛
// برای استفاده در صفحه در web_accessible_resources فهرست شده است.
(function () {
  if (document.getElementById("fa-trans-font-style")) return;
  const fontUrl = (file) => chrome.runtime.getURL("fonts/" + file);
  const style = document.createElement("style");
  style.id = "fa-trans-font-style";
  style.textContent = `
    @font-face {
      font-family: 'VazirmatnExt';
      src: url('${fontUrl("Vazirmatn-Regular.woff2")}') format('woff2');
      font-weight: 400;
      font-display: swap;
    }
    @font-face {
      font-family: 'VazirmatnExt';
      src: url('${fontUrl("Vazirmatn-Bold.woff2")}') format('woff2');
      font-weight: 700;
      font-display: swap;
    }
    /* فونت و ارتفاع خط فقط روی عناصری که متنشان ترجمه شده اعمال می‌شود
       تا فونت‌های آیکون (Font Awesome، Material Icons) و چیدمان صفحه خراب نشوند،
       و فقط متن‌های ترجمه‌شده راست‌چین می‌شوند، نه چیدمان صفحه */
    html[fa-trans="on"] [fa-trans-applied] {
      font-family: 'VazirmatnExt', 'Vazirmatn', Tahoma, sans-serif !important;
      line-height: 1.9 !important;
      direction: rtl !important;
      unicode-bidi: isolate !important;
      text-align: start !important;
    }
  `;
  document.head.appendChild(style);
})();
