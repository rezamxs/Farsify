# Farsify | فارسی‌فای

[![CI](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/rezamxs/Farsify)](https://github.com/rezamxs/Farsify/releases/latest)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

صفحه‌های وب و متن انتخاب‌شده را به فارسی بخوانید. فارسی‌فای ابتدا متن قابل مشاهده را ترجمه می‌کند و با اسکرول سراغ بخش‌های بعدی می‌رود.

Translate web pages and selected text into Persian. Farsify starts with visible content and translates more as you scroll.

**[English guide](#english) · [راهنمای فارسی](#persian) · [Release notes / تغییرات ۲.۰.۱](https://github.com/rezamxs/Farsify/releases/tag/v2.0.1)**

| Browser / مرورگر | Download / دریافت 2.0.1 |
|---|---|
| Firefox | [firefox-farsify-v2.0.1.zip](https://github.com/rezamxs/Farsify/releases/download/v2.0.1/firefox-farsify-v2.0.1.zip) |
| Chrome, Edge, Brave, Opera | [chrome-farsify-v2.0.1.zip](https://github.com/rezamxs/Farsify/releases/download/v2.0.1/chrome-farsify-v2.0.1.zip) |

<a id="persian"></a>
## راهنمای فارسی

### نصب دستی

۱. بستهٔ مرورگر خود را از جدول بالا دریافت و از حالت فشرده خارج کنید.

۲. در فایرفاکس به `about:debugging#/runtime/this-firefox` بروید، **Load Temporary Add-on** را بزنید و فایل `manifest.json` را انتخاب کنید. نصب موقت با بستن و اجرای دوبارهٔ فایرفاکس حذف می‌شود.

۳. برای کروم به `chrome://extensions` بروید، **Developer mode** را روشن کنید و با **Load unpacked** پوشهٔ حاوی `manifest.json` را انتخاب کنید. در مرورگرهای مبتنی بر کروم همین کار را در صفحهٔ افزونه‌ها انجام دهید.

### استفاده

- با کلید افزونه یا `Alt+Shift+F` ترجمهٔ تب را روشن و خاموش کنید. با خاموش کردن، متن اصلی برمی‌گردد.
- برای ترجمهٔ یک عبارت، آن را انتخاب کنید و از منوی راست‌کلیک «ترجمهٔ انتخاب به فارسی» را بزنید. با Esc پنجره بسته می‌شود.
- در تنظیمات، نمایش دوزبانه یا نمایش اصل متن با حرکت موس را انتخاب کنید. فونت، اندازه، ضخامت، فاصلهٔ خطوط و تم هم قابل تغییرند. در پایان «ذخیره و اعمال تنظیمات» را بزنید.
- در واژه‌نامه هر خط را به شکل `API = رابط برنامه‌نویسی` بنویسید. حالت برنامه‌نویسی الگوهای رایج کد را حفظ می‌کند. حالت چت هنگام تولید پاسخ کمی صبر می‌کند.
- درصد پیشرفت مربوط به متن‌های واردشده به صف است و با اسکرول تغییر می‌کند. تعداد موارد ناموفق جدا نمایش داده می‌شود.

### حریم خصوصی

ترجمهٔ خودکار برای هر سایت با اجازهٔ شما فعال می‌شود. در حالت آنلاین، متن‌های واجد شرایط یا عبارت انتخابی به سرویس ترجمه ارسال می‌شوند. برای صفحات محرمانه از سرویس آنلاین استفاده نکنید. حالت خودکار برای متن با برچسب انگلیسی ابتدا MyMemory و در صورت خطا گوگل را امتحان می‌کند. برای سایر متن‌ها از تشخیص زبان گوگل استفاده می‌کند. مسیر گوگل (`translate.googleapis.com`) غیررسمی است و ممکن است بدون اعلام قبلی محدود یا تغییر کند. محتوای `iframe`ها و متن‌های دارای الفبای عربی/فارسی (برای جلوگیری از ترجمهٔ دوبارهٔ فارسی) نادیده گرفته می‌شوند و حالت برنامه‌نویسی کلمات تمام‌بزرگ را هم حفظ می‌کند.

حالت محلی به LibreTranslate با پشتیبانی فارسی و بدون کلید روی `127.0.0.1:5000` نیاز دارد. فونت وزیرمتن ممکن است از jsDelivr دریافت شود و در حالت آفلاین یا صفحات با CSP سخت‌گیرانه بارگذاری نشود. متن اصلی و ترجمه در کش محلی مرورگر ذخیره می‌شوند (سقف ۲۰۰۰ مورد و ۴ مگابایت). پاک کردن کش، واژه‌نامه و تنظیمات را حفظ می‌کند.

<a id="english"></a>
## English

### Manual installation

Extract the ZIP for your browser from the table above.

- **Firefox** — Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the extracted `manifest.json`. Repeat after restarting Firefox.
- **Chromium browsers** — Open the extensions page, such as `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`.

### Reading and translation

Toggle translation with the toolbar switch or `Alt+Shift+F`. Turn it off to restore the page. Select text and right-click to translate a selection. Press Esc to dismiss the result.

Choose bilingual reading or hover for original text. Adjust the theme, typeface, size, weight and line spacing, then save. Add one glossary entry per line, such as `API = رابط برنامه‌نویسی`. Programming mode preserves common code patterns. Streaming mode waits for a pause in changing text. Progress covers queued text nodes and can change as you scroll.

### Providers and privacy

Automatic translation requires permission for each site. Online translation sends eligible page text or your selection to a provider. Avoid using online translation on sensitive pages.

- **Automatic** uses MyMemory for English-tagged content with Google fallback. Other text uses Google language detection.
- **Google** detects the source language via the unofficial `translate.googleapis.com` endpoint, which may rate-limit or change without notice. **MyMemory** assumes English.
- **Local** sends translation requests to a separately installed LibreTranslate server at `http://127.0.0.1:5000` with Persian support and no API key. Vazirmatn fonts may still load from jsDelivr (unless blocked by CSP or offline).

Embedded `<iframe>` content and Arabic-script text (to avoid re-translating Persian) are skipped. Programming mode also preserves ALL-CAPS words. Source text and translations are cached in browser storage (up to 2,000 entries and 4 MB). Clearing the cache preserves settings and the glossary.

### Build and test

Python 3 builds both ZIPs in `dist/`. Node.js 20 runs the translation tests.

```sh
python3 build.py
node --test tests/background.test.js
```

[CI](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml) also exercises the packaged content script and popup in Firefox and Chrome with mocked extension APIs and translation responses.

[MIT license](LICENSE)
