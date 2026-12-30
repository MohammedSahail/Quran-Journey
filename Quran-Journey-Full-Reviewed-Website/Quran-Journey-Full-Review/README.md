# Quran Journey — Full Review Build

This is a reviewed replacement for the static website source. It retains the current emerald/ivory UI and existing dashboard/tracker features while fixing the Quran reader request flow.

## Run locally

1. Extract this folder.
2. (Optional) Put your uploaded `quran-roman-urdu-hindi.pdf` in `assets/quran-roman-urdu-hindi.pdf` if you want the supplementary PDF link to work. Do not rename the PDF link unless you update `index.html`.
3. Open this folder in VS Code / Antigravity.
4. Run `python -m http.server 8000` in this folder.
5. Open `http://localhost:8000`.

## Quran reader fixes

- Surah requests use `/surah/{number}/{edition}`.
- Juz/Para requests use `/juz/{number}/{edition}` separately for Arabic and translation. The old build called `/juz/{number}/editions/{arabic},{translation}`, which is not a supported AlQuran Cloud route and caused the HTTP 404 in the screenshot.
- Uses the primary AlQuran Cloud API and its documented alternate host as fallback.
- Offers Saheeh International, Pickthall, Yusuf Ali and Muhammad Asad English translations.
- Requests the provider's English transliteration edition; never invents transliteration if unavailable.
- Caches the last five complete Surah/Para text selections in browser storage for faster repeat reading and temporary offline reading.
- Supports all 114 Surahs and all 30 Juz/Paras, previous/next, verse bookmarks, mark-as-read, favourite Surahs and 1x–8x auto-scroll.
- Favourite changes are synchronised between the Surah list and reader favourites bar.
- Auto-scroll pauses when the tab is hidden or the reader page is left.
- Service worker no longer serves `index.html` as a fallback for failed API or script requests.

## Important boundaries

- The uploaded PDF is a supplementary reader. The verse-by-verse UI uses the selected verified text editions from AlQuran Cloud.
- This build still stores progress/favourites locally. Supabase Auth and cloud sync are the next integration phase and are not claimed to be connected here.
- API availability and content must be tested in the user's browser/network. The source code was syntax-checked and UI-tested against mocked API responses.
- Do not treat translations as tafsir or a substitute for qualified scholarship.
