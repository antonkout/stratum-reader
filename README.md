# Stratum Reader

New papers from the journals you choose, in one place. A static site with no server, accounts or build step. Papers come from the [Crossref](https://www.crossref.org) and [PLOS](https://api.plos.org) APIs, straight to the visitor's browser.

## Files

| File | What it is |
|---|---|
| `site/index.html` | Page structure, including Settings |
| `site/styles.css` | Styles, light and dark |
| `site/app.js` | Everything the app does |
| `site/privacy.html` | Privacy page. Update it when the app contacts a new service |
| `site/_headers` | Security headers Netlify sends. New services must be allowed here |
| `site/fonts/` | Fonts and their licences |

## Common changes

- **Offer another journal in Settings:** add a line to `CATALOG` in `app.js`.
- **Change what the welcome screen suggests:** edit `STARTERS` in `app.js`.

## Preview on your computer

```bash
python3 -m http.server 8000 --directory site
```

Then open http://localhost:8000. This does not apply `_headers`, so check the Netlify Deploy Preview too.

## Publish

Netlify publishes the `main` branch. Open a pull request to get a preview link first, then merge it to go live.

Visitors' journals and saved papers are stored in their browser under the site's address. Changing the address means they start again unless they restore a backup.
