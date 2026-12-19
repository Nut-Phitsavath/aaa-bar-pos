# AAA Bar POS — User Manual

| File | What it is |
|---|---|
| `AAA-POS-User-Manual-EN.pdf` / `.html` | English edition (13 chapters, 50 sections, 58 figures) |
| `AAA-POS-User-Manual-LO.pdf` / `.html` | Lao edition (ພາສາລາວ), screenshots taken with the app in Lao |
| `images/en`, `images/lo` | Annotated screenshots (red numbered arrows) |
| `src/content.en.js`, `src/content.lo.js` | The manual text. Edit these, then rebuild |
| `src/build.js` | Builds the two HTML files |
| `tools/` | Screenshot bot (Playwright) and PDF printer |

## Rebuild the text only

```bash
node docs/user-manual/src/build.js
```

## Retake screenshots after a UI change

The bot signs in with the seed logins (`admin/1675`, see the main README), so run it against a
**dev database**, never the bar's till. It blocks every non-GET API call, so it cannot change data.

1. `npm run dev`
2. In a scratch folder: `npm i playwright-core`, then copy `tools/*` into it.
3. Dump the dictionary: `node --experimental-strip-types -e "import('./lib/translations.ts').then(m=>require('fs').writeFileSync('<scratch>/tr.json',JSON.stringify(m.translations)))"`
4. `SPEC=<scratch>/specAll.js OUTDIR=<scratch>/out LANGS=en,lo node shoot.js` (Git Bash: prefix `MSYS_NO_PATHCONV=1`)
5. Copy `out/en` and `out/lo` into `images/`, run `src/build.js`, then `node pdf.js <repo>/docs/user-manual`.

`spec*.js` holds the open-session and shift IDs from the dev database the screenshots were taken from; update them for another database.
