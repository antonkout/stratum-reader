# Stratum Reader

New papers from the journals you choose, in one place. A static site with no server, accounts or build step. Papers come from the [Crossref](https://www.crossref.org) and [PLOS](https://api.plos.org) APIs, straight to the visitor's browser.

## Files

| File | What it is |
|---|---|
| `site/index.html` | Page structure, including Settings |
| `site/styles.css` | Styles, light and dark |
| `site/app.js` | Everything the app does |
| `site/journals.js` | The subjects and journals on offer |
| `site/about.html`, `about.css`, `about.js` | "How Stratum works" page, where the subject layers settle as you scroll. Its counts come from `journals.js` |
| `site/privacy.html` | Privacy page. Update it when the app contacts a new service |
| `site/404.html` | Shown for addresses that don't exist |
| `site/share.png` | Picture shown when someone shares a link. The page tags that use it contain the full site address, so update them if the address changes |
| `site/manifest.webmanifest`, `site/icon-*.png` | Name and icons used when Stratum is installed as an app |
| `site/sw.js` | Lets Stratum open offline. Add new site files to its `FILES` list |
| `site/_headers` | Security headers Netlify sends. New services must be allowed here |
| `site/fonts/` | Fonts and their licences |

## Common changes

- **Offer another journal or subject:** edit `site/journals.js`. The top of the file explains the format.
- **Change what a new reader starts with:** edit the `start` list of a subject in the same file.

## Preview on your computer

```bash
python3 -m http.server 8000 --directory site
```

Then open http://localhost:8000. This does not apply `_headers`, so check the Netlify Deploy Preview too.

## Publish

Netlify publishes the `main` branch. Open a pull request to get a preview link first, then merge it to go live.

Visitors' journals and saved papers are stored in their browser under the site's address. Changing the address means they start again unless they restore a backup.
