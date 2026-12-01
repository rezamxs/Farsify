# 🌍 Farsify

[![CI](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rezamxs/Farsify/actions/workflows/ci.yml?query=branch%3Amain)
[![Release](https://img.shields.io/github/v/release/rezamxs/Farsify?sort=semver)](https://github.com/rezamxs/Farsify/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](#english) | [فارسی](#فارسی)

<a name="english"></a>
## English

A browser extension that translates web pages into **Persian (Farsi)** with one click and renders them in the **Vazirmatn** font, without breaking the page layout.

- 🌐 Translates page text to Persian: free MyMemory API (English → Persian) first, Google Translate (auto-detected source language) as fallback
- ✒️ Vazirmatn font with proper Persian line-height
- 🧩 Translates text only — page layout and design stay untouched
- 🔀 Per-tab on/off toggle in the toolbar popup. Turn it off and the original text is restored
- 🔄 Keeps translating content that loads later, and re-applies after a reload or navigation within the same site (after moving to a different site, just open the popup and it re-applies)
- ⛔ Skips code blocks, form fields, editable areas, and anything marked `translate="no"` / `.notranslate`
- 💾 Caches up to ~2,000 translations locally to save requests

### Download

Latest release: **[v1.2.0](https://github.com/rezamxs/Farsify/releases/tag/v1.2.0)**: `chrome-farsify-v1.2.0.zip` (Chrome, Brave, Edge, Opera) and `firefox-farsify-v1.2.0.zip` (Firefox). All versions are on the [Releases page](https://github.com/rezamxs/Farsify/releases), or [build it from source](#build-from-source).

The release ZIPs are installed manually (developer mode / temporary add-on), as shown below.

### Install (Chrome / Brave / Edge / Opera)

1. Download `chrome-farsify-*.zip` from [Releases](https://github.com/rezamxs/Farsify/releases) and extract it
2. Open `chrome://extensions` (or `brave://extensions`, `edge://extensions`, `opera://extensions`)
3. Enable **Developer mode**
4. Click **Load unpacked** and select the extracted folder

### Install (Firefox)

1. Download `firefox-farsify-*.zip` from [Releases](https://github.com/rezamxs/Farsify/releases) and extract it
2. Open `about:debugging#/runtime/this-firefox`
3. Click **Load Temporary Add-on** and select the `manifest.json` inside

Requires Firefox 115 or later. Firefox removes temporary add-ons when it restarts, so you need to load it again after each restart.

On Firefox 115–126, the first time you turn translation on, Firefox asks to allow access to the two translation services (MyMemory and Google Translate). Translation needs this; if you decline, the switch turns back off.

### Usage

Open a page, click the Farsify icon in the toolbar, and switch on **ترجمه‌ی این صفحه** ("translate this page"). Switch it off to restore the original text.

If translation fails, the popup says why: the page cannot be translated (browser pages, extension stores), you are offline, the free translation quota is used up, the service did not answer in time, and so on. Switch it on again to retry.

### Permissions, and why

| Permission | Why |
|---|---|
| `activeTab` | Access to the current tab only, and only after you click the toolbar icon. There is no access to all sites. |
| `scripting` | To insert the translation script and the Vazirmatn/RTL stylesheet into that tab. |
| `storage` | To remember which tabs are switched on (session only) and to cache translations locally. |
| Host access to `api.mymemory.translated.net` and `translate.googleapis.com` | To send page text to the two translation services. Nothing else is contacted. |
| `web_accessible_resources` (the two font files) | So pages can load the bundled Vazirmatn font. |

### Known limitations

- **Strict Content-Security-Policy sites** (e.g. GitHub): the stylesheet is inserted by the browser (`scripting.insertCSS`), so right-to-left layout works, but a page whose CSP `font-src` does not allow extension URLs can still block the font file itself; text then shows in Tahoma.
- **Firefox 115–126 permission prompt**: these versions do not grant the translation hosts at install. The first time you switch translation on, Firefox asks; if you decline, the switch turns back off. You can also allow them later in `about:addons` → Farsify → Permissions. Firefox 127+ grants them at install.
- **After moving to another site** in the same tab, the browser withdraws `activeTab` access, so translation pauses until you open the popup again (it then re-applies on its own).
- Browser pages (`chrome://`, `about:`), extension stores, PDFs and other pages the browser does not let extensions script cannot be translated.
- Text inside iframes, shadow DOM, images, canvas, form fields, `code`/`pre` blocks is not translated.
- Both services are free public endpoints with daily quotas; heavy use can hit "quota used up" (the popup says so). A text the page keeps rewriting (clocks, counters) is re-translated at most 8 times per session.
- The source language is assumed to be English for MyMemory; Google (the fallback, and the service for text over 480 characters) detects it automatically.

### Build from source

Needs only Python 3 (standard library, no dependencies):

```bash
git clone https://github.com/rezamxs/Farsify.git
cd Farsify
python3 build.py
```

Builds two ZIPs into `dist/`: one for Chromium browsers, one for Firefox, each with only the files the extension needs at run time. Install them the same way as above, or load the repository folder itself unpacked in Chrome (`manifest.json` at the root is the Chrome manifest).

Tests (Node.js 20+, jsdom as a dev dependency only): `npm ci && npm test`.

### Privacy

When translation is on, the text of the page is sent to the **MyMemory** translation API (and to **Google Translate** as a fallback) to be translated. Don't turn it on for pages with private or sensitive content. The Vazirmatn font is bundled inside the extension (SIL Open Font License, see `fonts/OFL.txt`), so no font request leaves your browser. Translations are cached locally in your browser; the extension collects nothing else and has no analytics.

### License

[MIT](LICENSE)

<a name="فارسی"></a>
## فارسی

افزونه‌ی مرورگر برای ترجمه‌ی صفحات وب به فارسی با یک کلیک و نمایش آن‌ها با فونت وزیرمتن، بدون تغییر در طراحی و چیدمان سایت.

- ترجمه‌ی متن صفحات به فارسی: اول با API رایگان MyMemory (انگلیسی به فارسی)، و در صورت خطا با گوگل‌ترنسلیت (تشخیص خودکار زبان مبدأ)
- فونت وزیرمتن با ارتفاع خط مناسب فارسی
- فقط متن ترجمه می‌شود؛ چیدمان و طراحی سایت دست‌نخورده می‌ماند
- کلید روشن/خاموش جدا برای هر تب در پنجره‌ی افزونه؛ با خاموش کردن، متن اصلی برمی‌گردد
- محتوایی که بعداً به صفحه اضافه می‌شود هم ترجمه می‌شود، و بعد از رفرش یا رفتن به صفحه‌ی دیگری از همان سایت، ترجمه دوباره اعمال می‌شود (بعد از رفتن به سایت دیگر، کافی است پنجره‌ی افزونه را باز کنید تا دوباره اعمال شود)
- کد، فرم‌ها، بخش‌های قابل ویرایش و هر چیزی که با `translate="no"` یا `.notranslate` علامت خورده ترجمه نمی‌شود تا صفحه خراب نشود
- تا حدود ۲۰۰۰ ترجمه به‌صورت محلی کش می‌شود تا درخواست‌ها کمتر شوند

### دانلود

آخرین نسخه: **[v1.2.0](https://github.com/rezamxs/Farsify/releases/tag/v1.2.0)**، شامل `chrome-farsify-v1.2.0.zip` (کروم، بریو، اج، اپرا) و `firefox-farsify-v1.2.0.zip` (فایرفاکس). همه‌ی نسخه‌ها در [صفحه‌ی Releases](https://github.com/rezamxs/Farsify/releases) هستند، یا خودتان از سورس بیلد بگیرید (پایین‌تر).

فایل‌های ZIP نسخه‌ها طبق مراحل زیر به‌صورت دستی نصب می‌شوند (Developer mode در کروم، افزونه‌ی موقت در فایرفاکس).

### نصب در کروم / بریو / اج / اپرا

1. فایل `chrome-farsify-*.zip` را از [Releases](https://github.com/rezamxs/Farsify/releases) دانلود و Extract کنید
2. به `chrome://extensions` بروید (یا `brave://extensions`، `edge://extensions`، `opera://extensions`)
3. Developer mode را روشن کنید
4. Load unpacked را بزنید و پوشه‌ی extract شده را انتخاب کنید

### نصب در فایرفاکس

1. فایل `firefox-farsify-*.zip` را از [Releases](https://github.com/rezamxs/Farsify/releases) دانلود و Extract کنید
2. به `about:debugging#/runtime/this-firefox` بروید
3. Load Temporary Add-on را بزنید و فایل `manifest.json` داخل پوشه را انتخاب کنید

به فایرفاکس ۱۱۵ یا جدیدتر نیاز دارد. فایرفاکس افزونه‌های موقت را با بسته شدن مرورگر حذف می‌کند، پس بعد از هر بار اجرای دوباره‌ی فایرفاکس باید دوباره آن را بارگذاری کنید.

در فایرفاکس ۱۱۵ تا ۱۲۶، اولین بار که ترجمه را روشن می‌کنید، فایرفاکس برای دسترسی به دو سرویس ترجمه (MyMemory و Google Translate) اجازه می‌خواهد. ترجمه بدون این اجازه کار نمی‌کند و اگر رد کنید، کلید دوباره خاموش می‌شود.

### استفاده

صفحه را باز کنید، روی آیکن Farsify در نوار ابزار بزنید و کلید **ترجمه‌ی این صفحه** را روشن کنید. با خاموش کردن کلید، متن اصلی برمی‌گردد.

اگر ترجمه انجام نشود، پنجره‌ی افزونه دلیلش را می‌گوید: صفحه قابل ترجمه نیست (صفحه‌های داخلی مرورگر، فروشگاه افزونه‌ها)، اینترنت قطع است، سهمیه‌ی رایگان سرویس ترجمه تمام شده، سرویس به‌موقع پاسخ نداده و مانند این‌ها. برای تلاش دوباره کلید را دوباره روشن کنید.

### دسترسی‌ها و دلیل هر کدام

| دسترسی | دلیل |
|---|---|
| `activeTab` | فقط دسترسی به تب فعلی، و فقط بعد از کلیک شما روی آیکن افزونه. به همه‌ی سایت‌ها دسترسی ندارد. |
| `scripting` | برای درج اسکریپت ترجمه و استایل وزیرمتن/راست‌چین در همان تب. |
| `storage` | برای به خاطر سپردن تب‌های روشن (فقط در همین نشست) و کش محلی ترجمه‌ها. |
| دسترسی به `api.mymemory.translated.net` و `translate.googleapis.com` | برای فرستادن متن صفحه به دو سرویس ترجمه. به جای دیگری درخواست فرستاده نمی‌شود. |
| `web_accessible_resources` (دو فایل فونت) | تا صفحه بتواند فونت وزیرمتنِ داخل افزونه را بارگذاری کند. |

### محدودیت‌های شناخته‌شده

- **سایت‌هایی با CSP سخت‌گیرانه** (مثل GitHub): استایل را خود مرورگر درج می‌کند (`scripting.insertCSS`)، پس راست‌چین شدن کار می‌کند؛ اما اگر `font-src` صفحه آدرس‌های افزونه را مجاز نکند، خود فایل فونت ممکن است مسدود شود و متن با Tahoma نمایش داده شود.
- **پنجره‌ی اجازه در فایرفاکس ۱۱۵ تا ۱۲۶**: این نسخه‌ها هنگام نصب به سرویس‌های ترجمه دسترسی نمی‌دهند. اولین بار که ترجمه را روشن می‌کنید فایرفاکس اجازه می‌خواهد و اگر رد کنید کلید خاموش می‌شود. بعداً هم می‌توانید از `about:addons` ← Farsify ← Permissions اجازه دهید. فایرفاکس ۱۲۷ به بعد هنگام نصب اجازه می‌دهد.
- **بعد از رفتن به سایت دیگر** در همان تب، مرورگر دسترسی `activeTab` را پس می‌گیرد و ترجمه تا باز کردن دوباره‌ی پنجره‌ی افزونه متوقف می‌ماند (با باز کردن آن خودکار دوباره اعمال می‌شود).
- صفحه‌های داخلی مرورگر (`chrome://`، `about:`)، فروشگاه افزونه‌ها، PDF و صفحه‌هایی که مرورگر اجازه‌ی اسکریپت به افزونه نمی‌دهد ترجمه نمی‌شوند.
- متن داخل iframe، shadow DOM، تصویر، canvas، فیلدهای فرم و بلوک‌های `code`/`pre` ترجمه نمی‌شود.
- هر دو سرویس رایگان و عمومی هستند و سهمیه‌ی روزانه دارند؛ با استفاده‌ی زیاد ممکن است سهمیه تمام شود (پنجره‌ی افزونه همین را می‌گوید). متنی که صفحه مدام بازنویسی می‌کند (ساعت، شمارنده) در هر بار روشن بودن حداکثر ۸ بار ترجمه می‌شود.
- زبان مبدأ برای MyMemory انگلیسی فرض می‌شود؛ گوگل (سرویس پشتیبان، و سرویس متن‌های بلندتر از ۴۸۰ نویسه) زبان را خودکار تشخیص می‌دهد.

### بیلد از سورس

فقط به Python 3 نیاز دارد (بدون وابستگی اضافه):

```bash
git clone https://github.com/rezamxs/Farsify.git
cd Farsify
python3 build.py
```

دو فایل ZIP در پوشه‌ی `dist/` ساخته می‌شود: یکی برای مرورگرهای کرومیومی و یکی برای فایرفاکس، هر کدام فقط با فایل‌هایی که افزونه هنگام اجرا لازم دارد. در کروم می‌توانید خود پوشه‌ی مخزن را هم با Load unpacked بارگذاری کنید.

تست‌ها (Node.js 20 به بالا، jsdom فقط برای توسعه): `npm ci && npm test`.

### حریم خصوصی

وقتی ترجمه روشن است، متن صفحه برای ترجمه به سرویس **MyMemory** (و در صورت خطا به **Google Translate**) فرستاده می‌شود. برای صفحه‌هایی با اطلاعات خصوصی یا حساس ترجمه را روشن نکنید. فونت وزیرمتن داخل خود افزونه است (مجوز SIL Open Font License، فایل `fonts/OFL.txt`) و برای آن هیچ درخواستی به بیرون فرستاده نمی‌شود. ترجمه‌ها فقط به صورت محلی در مرورگر شما کش می‌شوند؛ افزونه اطلاعات دیگری جمع‌آوری نمی‌کند و هیچ ابزار آماری ندارد.

### لایسنس

[MIT](LICENSE)
