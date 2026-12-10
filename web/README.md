# Portfolio Website

Professional static site for showing the projects in `../projects/`.
No framework, no database rendering — **each project's `README.md` is its content page.**

## Update a project page

1. Edit `projects/<slug>/README.md` — visitor-facing Markdown.
   - Line 1 (`# Title`), then one intro paragraph: used as the hero tagline.
   - Everything from the first `##` heading down renders as the article.
   - A `## Agent Notes …` section is internal-only: the build strips it.
2. If needed, edit display metadata only in `projects/<slug>/data.json`:
   `name`, `tags`, `maturity` (`active` | `prototype` | `archived` — archived projects are excluded).
3. Rebuild:

```bash
cd web
npm run build   # writes web/dist/
npm run dev     # build + serve at http://localhost:8080
```

`web/dist/` works from `file://` (double-click `index.html`), any subpath,
or any static host — all URLs are relative. No server, analytics, or tracking.

## How a project page is composed

| Part | Source |
|---|---|
| Hero slide: name, `01 · Active` kicker | `data.json` (`name`, `maturity`) |
| Hero tagline | README intro paragraph (falls back to `data.json` description) |
| Hero chips | `data.json` `tags` (first 6) |
| Hero Contents list | README `##`/`##`++ headings, anchor-linked |
| Article below the fold | Rest of README.md, Markdown → HTML (GFM tables/code) |
| Index cards | Name + tagline + status/tags |

Navigation: `←/→` arrow keys move between projects; theme toggle respects
`prefers-color-scheme` and remembers the choice. Print stylesheet renders
just the article.

## Notes / limits

- README Markdown is trusted source (it lives in this repo); the build still
  strips `<script>`/`<iframe>`/inline handlers. Don't paste untrusted HTML in.
- Images referenced relatively from a README need assets under `web/public/`
  (copied verbatim to `dist/`). Current READMEs contain none.
- Dependencies: `marked` (Markdown, build-time only) and `http-server` (dev only).
  Nothing runs client-side except the theme/keyboard script.
