# Third-Party Notices

Farsify is licensed under the [MIT License](LICENSE). This extension references or connects to the following third-party resources and services.

## Fonts (loaded externally at runtime)

### Vazirmatn

- **Author / Copyright:** Copyright 2015 The Vazirmatn Project Authors (Saber Rastikerdar)
- **Source:** https://github.com/rastikerdar/vazirmatn
- **License:** SIL Open Font License 1.1 (https://github.com/rastikerdar/vazirmatn/blob/master/OFL.txt)
- **Usage:** Loaded at runtime from jsDelivr (`font.js`) when Persian translation is enabled. No font binaries are redistributed in this repository.

## Translation services

- **MyMemory Translation API** (`api.mymemory.translated.net`) — third-party web service used in Automatic and MyMemory modes.
- **Google Translate** (`translate.googleapis.com`) — unofficial public endpoint used in Automatic fallback and Google modes.
- **LibreTranslate** (https://github.com/LibreTranslate/LibreTranslate, AGPL-3.0) — optional local server hosted separately by the user at `http://127.0.0.1:5000`; not bundled in this repository.
