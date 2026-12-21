# castbot-site

Marketing website for [castbot](https://github.com/scott/castbot), built with plain static HTML, modular CSS, and zero-dependency JavaScript (strict CSP ready, no build step).

## Structure

- `index.html`: Main marketing page.
- `docs/`: Static documentation pages synced from [castbot](https://github.com/scott/castbot) (`docs/index.html`, `docs/<slug>/index.html`, and `docs/search-index.json`).
- `styles/tokens.css`: Bundled font faces and dark/light theme tokens matching castbot.
- `styles/main.css`: Page layout, sections, and responsive rules.
- `styles/demo.css`: Interactive castbot workspace preview (desktop and phone modes).
- `styles/docs.css`: Documentation layout, sidebar, search results, TOC, and markdown prose styles.
- `scripts/theme.js`: Theme toggle with `localStorage` persistence and system preference detection.
- `scripts/site.js`: Responsive navigation menu, interactive workspace preview, 7-panel explorer, connection filters, and install command switcher.
- `scripts/docs.js`: Client-side ranked documentation search, copy buttons on code blocks, TOC scroll highlight, and mobile menu.
- `scripts/sync-docs.py`: Zero-dependency Python 3 generator to re-sync `docs/` from a local `castbot` checkout.
- `assets/`: SVG favicon and bundled `woff2` fonts (`Bricolage Grotesque`, `Hanken Grotesk`, `IBM Plex Mono`).
- `prototypes/`: Archived design exploration prototypes (`prototypes/index.html`).

## Syncing Documentation

To refresh `docs/` after updating documentation in the main `castbot` repository:

```bash
python3 scripts/sync-docs.py ../castbot
```

The generated HTML and search index are committed so deployment still requires no build step.

## Local Preview

```bash
python3 -m http.server 8081 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8081/`.

## Deployment

Deploy the repository root as a static site on Cloudflare Pages, GitHub Pages, DigitalOcean App Platform, or Caddy. No build command is required.
