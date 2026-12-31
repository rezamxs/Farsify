# Farsify | فارسی‌فای

[![CI](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/rezamxs/Farsify?sort=semver&style=flat-square&color=087F8C)](https://github.com/rezamxs/Farsify/releases/latest)
[![Release asset downloads](https://img.shields.io/github/downloads/rezamxs/Farsify/total?style=flat-square&label=asset%20downloads&color=4267AC)](https://github.com/rezamxs/Farsify/releases)
[![MIT license](https://img.shields.io/badge/license-MIT-42526A?style=flat-square)](LICENSE)

**Read the text on screen first.** Translate a page or a selection into Persian in Chrome or Firefox. Hover to check the original, or keep both languages visible.

<div dir="rtl">

فارسی‌فای ابتدا متن قابل مشاهده را ترجمه می‌کند و با پیمایش صفحه سراغ بخش‌های بعدی می‌رود. برای ترجمهٔ بخشی از متن، آن را انتخاب و راست‌کلیک کنید.

</div>

**[English guide](#english) · [راهنمای فارسی](#persian) · [Release notes / تغییرات ۲.۰.۴](https://github.com/rezamxs/Farsify/releases/tag/v2.0.4)**

![ترجمهٔ صفحه از انگلیسی به فارسی و نمایش پاراگراف اصلی با حرکت ماوس](docs/images/page-translation.gif)

*در این نمونهٔ آفلاین، با روشن کردن فارسی‌فای متن صفحه فارسی می‌شود. با بردن نشانگر روی ترجمه، متن انگلیسی را هم می‌بینید.*

| Browser / مرورگر | Download / دریافت 2.0.4 |
|---|---|
| Firefox | [firefox-farsify-v2.0.4.zip](https://github.com/rezamxs/Farsify/releases/download/v2.0.4/firefox-farsify-v2.0.4.zip) |
| Chrome, Edge, Brave, Opera | [chrome-farsify-v2.0.4.zip](https://github.com/rezamxs/Farsify/releases/download/v2.0.4/chrome-farsify-v2.0.4.zip) |

<a id="persian"></a>
## راهنمای فارسی

<div dir="rtl">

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

### تغییرات ۲.۰.۴

- افزودن بررسی خودکار آخرین ریلیز گیت‌هاب (با کش ۶ ساعته): وقتی نسخهٔ جدیدتری منتشر شده باشد، استفاده از افزونه تا زمان نصب نسخهٔ تازه متوقف می‌شود و هشدار همراه با لینک دانلود در پاپ‌آپ نمایش داده می‌شود. در حالت آفلاین یا خطای موقت شبکه، افزونه بدون اختلال به کار خود ادامه می‌دهد.

### تغییرات ۲.۰.۳

- بازطراحی کامل پاپ‌آپ با تم روشن و تاریکِ خوانا، کنتراست بالا، عرض ثابت `360px` و هماهنگی کارت شناور ترجمه با هویت بصری جدید.
- جایگزینی آیکون با مونوگرام چندسایزهٔ «ف» (`16`/`32`/`48`/`128` پیکسل) برای وضوح در نوار ابزار مرورگر.
- رفع ارسال قطعات تماماً فارسی به API در ترکیب فارسی و کد/واژه‌نامه و حفظ پرانتز متوازن در URLها (مثل ویکی‌پدیا).
- سریال‌سازی روشن/خاموش‌کردن هر تب و نوشتن/پاک‌کردن کش، بازیابی `loadCache` پس از خطای موقت، ساخت `AbortSignal` تازه در هر تلاش retry و گارد `display: contents` داخل `display: none` و `relatedTarget instanceof Node`.

### تغییرات ۲.۰.۲

- اصلاح تطبیق واژه‌نامه با مرز واژه و اولویت دادن به الگوهای کد و دامنه تا کلمات و آدرس‌های اینترنتی خراب نشوند.
- پشتیبانی از زبان‌های غیرلاتین (مثل روسی، چینی، ژاپنی و کره‌ای) و المان‌های `display: contents` همراه با حفظ فاصله‌های متن اصلی و جداسازی جهت در حالت دوزبانه.
- افزودن سقف حجم ۴ مگابایتی به کش محلی، بهبود همزمانی و پایداری ترجمه (شامل LibreTranslate محلی) و اصلاح خطای کاذب کلمهٔ `invalid` در MyMemory.
- رفع چشمک‌زدن کارت پیش‌نمایش روی عناصر تو‌در‌تو، اصلاح پیام‌های خطا و دسترس‌پذیری پاپ‌آپ و افزودن `LICENSE` به هر دو بستهٔ ZIP.

### حریم خصوصی

ترجمهٔ خودکار برای هر سایت با اجازهٔ شما فعال می‌شود. در حالت آنلاین، متن‌های واجد شرایط یا عبارت انتخابی به سرویس ترجمه ارسال می‌شوند. برای صفحات محرمانه از سرویس آنلاین استفاده نکنید. حالت خودکار برای متن با برچسب انگلیسی ابتدا MyMemory و در صورت خطا گوگل را امتحان می‌کند. برای سایر متن‌ها از تشخیص زبان گوگل استفاده می‌کند. مسیر گوگل (`translate.googleapis.com`) غیررسمی است و ممکن است بدون اعلام قبلی محدود یا تغییر کند. محتوای `iframe`ها و متن‌های دارای الفبای عربی/فارسی (برای جلوگیری از ترجمهٔ دوبارهٔ فارسی) نادیده گرفته می‌شوند و حالت برنامه‌نویسی کلمات تمام‌بزرگ را هم حفظ می‌کند.

حالت محلی به LibreTranslate با پشتیبانی فارسی و بدون کلید روی `127.0.0.1:5000` نیاز دارد. فونت وزیرمتن ممکن است از jsDelivr دریافت شود و در حالت آفلاین یا صفحات با CSP سخت‌گیرانه بارگذاری نشود. متن اصلی و ترجمه در کش محلی مرورگر ذخیره می‌شوند (سقف ۲۰۰۰ مورد و ۴ مگابایت). پاک کردن کش، واژه‌نامه و تنظیمات را حفظ می‌کند.

### چرا پاسخ قدیمی جای متن تازه را نمی‌گیرد؟

اگر متن صفحه هنگام ترجمه عوض شود، افزونه پیش از نمایش نتیجه دوباره متن همان بخش را بررسی می‌کند. اگر تغییر کرده باشد، ترجمهٔ تازه را در صف می‌گذارد. [آزمون مرورگر](tests/content.py) این حالت را با یک پاسخ دیررس بررسی می‌کند.

</div>

<a id="english"></a>
## English

### Manual installation

Extract the ZIP for your browser from the table above.

- **Firefox** — Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the extracted `manifest.json`. Repeat after restarting Firefox.
- **Chromium browsers** — Open the extensions page, such as `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`.

### Reading and translation

Toggle translation with the toolbar switch or `Alt+Shift+F`. Turn it off to restore the page. Select text and right-click to translate a selection. Press Esc to dismiss the result.

Choose bilingual reading or hover for original text. Adjust the theme, typeface, size, weight and line spacing, then save. Add one glossary entry per line, such as `API = رابط برنامه‌نویسی`. Programming mode preserves common code patterns. Streaming mode waits for a pause in changing text. Progress covers queued text nodes and can change as you scroll.

### What's new in 2.0.4

- Check GitHub Releases automatically (cached for 6 hours) and require updating before translating when a newer release is available, showing an update alert with a direct download link in the popup. Offline or transient network errors fail open so normal usage is unaffected.

### What's new in 2.0.3

- Redesign the popup with refined light and dark themes, high-contrast controls, a fixed `360px` width that avoids Chromium's initial shrink-to-fit collapse, and a matching in-page translation card.
- Replace the icon with a crisp multi-size Persian monogram (`16`, `32`, `48` and `128` px) for sharp toolbar rendering.
- Stop sending pure Persian fragments to translation APIs when mixed with code or glossary terms, and preserve balanced parentheses in URLs.
- Serialize per-tab enable/disable and cache persist/remove operations, retry `loadCache()` after transient storage failures, create a fresh `AbortSignal` per retry, and guard `display: none` ancestors of `display: contents` elements and `relatedTarget instanceof Node`.

### What's new in 2.0.2

- Fix glossary word boundaries and run code, URL and domain patterns before glossary terms so partial keys cannot corrupt ordinary words or domains.
- Support non-Latin scripts (such as Cyrillic, CJK and Korean) and `display: contents` elements, preserve leading/trailing whitespace, and isolate text direction in bilingual mode.
- Add a 4 MB byte cap to local translation caching, improve concurrency and retry handling (including local LibreTranslate), and avoid false-positive `invalid` rejections in MyMemory.
- Fix hover card flicker on nested elements, tighten popup error/accessibility handling, and bundle `LICENSE` in both ZIP packages.

### Providers and privacy

Automatic translation requires permission for each site. Online translation sends eligible page text or your selection to a provider. Avoid using online translation on sensitive pages.

- **Automatic** uses MyMemory for English-tagged content with Google fallback. Other text uses Google language detection.
- **Google** detects the source language via the unofficial `translate.googleapis.com` endpoint, which may rate-limit or change without notice. **MyMemory** assumes English.
- **Local** sends translation requests to a separately installed LibreTranslate server at `http://127.0.0.1:5000` with Persian support and no API key. Vazirmatn fonts may still load from jsDelivr (unless blocked by CSP or offline).

Embedded `<iframe>` content and Arabic-script text (to avoid re-translating Persian) are skipped. Programming mode also preserves ALL-CAPS words. Source text and translations are cached in browser storage (up to 2,000 entries and 4 MB). Clearing the cache preserves settings and the glossary.

### How page translation works

```mermaid
flowchart TD
  A["Visible text"] --> B["Translation request"]
  B --> C{"Cache hit?"}
  C -->|Yes| D["Return translation"]
  C -->|No| E["Selected provider"]
  E --> D
  D --> F["Check page text before applying"]
```

The [content script](content.js) observes scrolling and DOM edits. If the page changes while a request is in flight, it rechecks the text before writing the result. The [browser test](tests/content.py) delays a response, updates the page and checks that the latest text wins. The [background script](background.js) limits its translation cache by both entry count and byte size.

### Build and test

Python 3 builds both ZIPs in `dist/`. Node.js 20 runs the translation tests.

```sh
python3 build.py
node --test tests/background.test.js
```

[CI](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml) also exercises the packaged content script and popup in Firefox and Chrome with mocked extension APIs and translation responses.

### Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for local build and test instructions.

### Third-party notices and license

Farsify is released under the [MIT License](LICENSE). Runtime font attribution for [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (SIL OFL 1.1) and details on external translation endpoints are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
