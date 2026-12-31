# Contributing to Farsify

Bug reports, translation quality improvements, and pull requests are welcome.

## Local setup and tests

Requirements: Python 3 (for packaging) and Node.js 20+ (for tests).

```bash
python3 build.py
node --test tests/background.test.js
```

To test manually in a browser:

- **Chrome / Edge / Brave:** open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the repository root (or the unzipped folder in `dist/`).
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json` from the built Firefox package in `dist/`.

## Pull request guidelines

- Branch from `main` and keep changes focused.
- Add or update unit tests in `tests/background.test.js` or browser tests in `tests/content.py` when changing translation, caching, or DOM logic.
- Do not commit `dist/` build artifacts or local `.env` files.
- Keep `README.md` (both Persian and English sections) accurate when user-facing behavior changes.
