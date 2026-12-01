#!/usr/bin/env python3
"""بیلد افزونه برای کروم/بریو/اج (service_worker) و فایرفاکس (scripts)"""
import json, os, re, shutil, zipfile

SRC = os.path.dirname(os.path.abspath(__file__))
VERSION = json.load(open(os.path.join(SRC, "manifest.json")))["version"]
# FARSIFY_DIST: پوشه‌ی خروجی دیگر (برای تست)
DIST = os.environ.get("FARSIFY_DIST") or os.path.join(SRC, "dist")

# فقط فایل‌هایی که افزونه هنگام اجرا لازم دارد (به‌علاوه‌ی مجوز فونت) داخل ZIP می‌روند؛
# README، تست‌ها و ابزار توسعه نه. فهرست مجاز در tests/build.test.js بررسی می‌شود.
FILES = ["content.js", "page-style.js", "translator.js", "tab-session.js", "messages.js", "background.js",
         "popup.html", "popup.js", "host-access.js", "icon.png",
         # فونت وزیرمتن داخل بسته (فقط وزن‌های ۴۰۰ و ۷۰۰ که استفاده می‌شوند) + مجوز OFL آن
         "fonts/Vazirmatn-Regular.woff2", "fonts/Vazirmatn-Bold.woff2", "fonts/OFL.txt"]

# فایل‌هایی که background.js به آن‌ها نیاز دارد (کروم با importScripts، فایرفاکس از manifest)
BACKGROUND_SCRIPTS = ["page-style.js", "translator.js", "tab-session.js", "messages.js", "background.js"]

def check_package(work, manifest):
    """هر فایلی که manifest یا importScripts به آن اشاره می‌کند باید در بسته باشد"""
    bg = manifest.get("background", {})
    refs = list(bg.get("scripts", [])) + ([bg["service_worker"]] if "service_worker" in bg else [])
    refs += BACKGROUND_SCRIPTS + ["content.js"]
    popup = manifest["action"]["default_popup"]
    refs.append(popup)
    refs += re.findall(r'<script src="([^"]+)"', open(os.path.join(work, popup), encoding="utf-8").read())
    refs += re.findall(r"url\('([^':]+)'\)", open(os.path.join(work, popup), encoding="utf-8").read())
    for war in manifest.get("web_accessible_resources", []):
        refs += war["resources"]
    refs += list(manifest.get("icons", {}).values())
    missing = [r for r in refs if not os.path.isfile(os.path.join(work, r))]
    if missing:
        raise SystemExit(f"package {work} is missing: {missing}")

def make(dest_name, manifest_mod):
    work = os.path.join(DIST, dest_name.replace(".zip", ""))
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work)
    manifest = json.load(open(os.path.join(SRC, "manifest.json")))
    manifest.update(manifest_mod)
    with open(os.path.join(work, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    for fn in FILES:
        os.makedirs(os.path.dirname(os.path.join(work, fn)), exist_ok=True)
        shutil.copy(os.path.join(SRC, fn), os.path.join(work, fn))
    check_package(work, manifest)
    out = os.path.join(DIST, dest_name)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for root, _, fns in os.walk(work):
            for fn in fns:
                p = os.path.join(root, fn)
                z.write(p, os.path.relpath(p, work))
    print("built:", out)

# کروم / بریو / اج — Manifest V3 با service worker
make(f"chrome-farsify-v{VERSION}.zip", {})

# فایرفاکس — پس‌زمینه به صورت event page + شناسه gecko
make(f"firefox-farsify-v{VERSION}.zip", {
    "background": {"scripts": BACKGROUND_SCRIPTS},
    "browser_specific_settings": {
        "gecko": {"id": "farsify@rezamxs.github.io", "strict_min_version": "115.0"}
    }
})

print("done")
