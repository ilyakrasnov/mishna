# משניות (Mishnayot)

An offline-first web app for learning Mishnah daily: the full vocalized text of all 63 masechtot,
Bartenura, plain-Hebrew explanations (Berakhot and all of Seder Tahorot so far), the Mishna Yomit
schedule, personal plans,
and progress tracking that stays on the device.

Plain static files. No build step, no dependencies, no server, no accounts.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Service workers need `localhost` or HTTPS, so opening `index.html` from disk will not work offline.

## Deploy to GitHub Pages

1. Push this folder to a public repository.
2. Repository **Settings → Pages → Build and deployment**: Source "Deploy from a branch", branch `main`, folder `/ (root)`.
3. The app is served at `https://<user>.github.io/<repo>/`.

All paths are relative, so it works from a sub-path. `.nojekyll` tells Pages to serve the files as they are.

A new push shows up for returning users on their second open after the deploy: the service worker
serves the cached copy first and refreshes it in the background.

## What is stored where

| What | Where | Notes |
|---|---|---|
| App shell, fonts, catalogue, explanations | Cache `mishnayot-shell-v1` | Served from cache, refreshed in the background |
| Mishnah + Bartenura text (63 files, ~8 MB) | Cache `mishnayot-text-v1` | Downloaded once after the first visit; cache-first |
| Progress, plan, preferences | `localStorage["mishnayot.v1"]` | Per device and browser. Backup/restore is in Settings |

## Layout

```
index.html  styles.css  app.js     the whole app
sw.js  manifest.webmanifest  icons/  offline + install
fonts/                              Frank Ruhl Libre, Heebo (Hebrew + Latin subsets)
data/index.json                     sedarim, masechtot, mishnah counts, which masechtot have explanations
data/<masechet>.json                { m: [[mishnah…]], b: [[[bartenura comment…]]] }
data/explain/<masechet>.json        { intro, e: [[explanation…]] }
scripts/build_data.py               rebuilds data/ from Sefaria's export
```

## Rebuilding the text

```bash
python3 scripts/build_data.py /tmp/mishnah-cache data
```

Downloads the sources on the first run, then validates and rewrites `data/`. It also re-reads
`data/explain/` and lists the masechtot that have explanations in `data/index.json`.
If the text itself changes, bump `TEXT` in `sw.js` so devices fetch it again.

## Adding explanations for another masechet

Add `data/explain/<id>.json` with the same shape as `berakhot.json` (one string per mishnah, per
perek), then run `build_data.py`. The script fails if the shape does not match the masechet.

## Sources and licences

- Mishnah, vocalized: "Torat Emet 357". Public domain. Bikkurim chapter 4: "Version of the Gemara - vocalized". Public domain.
- Bartenura: "On Your Way". Public domain.
- All three via [Sefaria's export](https://github.com/Sefaria/Sefaria-Export).
- Explanations: written with AI assistance, drawing on Bartenura and on Dr. Joshua Kulp's
  "English Explanation of Mishnah" (CC-BY). They may contain mistakes and are not a halachic ruling.
- Mishna Yomit schedule: two mishnayot a day from 20 May 1947, checked against Hebcal.
- Fonts: Frank Ruhl Libre and Heebo, SIL Open Font License 1.1.
