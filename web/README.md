# Portfolio Website

Professional static site for showing the projects in `../projects/`.
Each project's content page is its real repo README: `../repos/<slug>/README.md`,
copied verbatim to `dist/readme/<slug>.md` and rendered dynamically in the
browser below an informative first slide. No framework.

## Update a project page

1. Edit `repos/<slug>/README.md` (the upstream project README) — that's the page body.
   Its first paragraph after the `# Title` becomes the hero tagline.
2. If needed, edit display metadata only in `projects/<slug>/data.json`:
   `name`, `tags`, `maturity` (`active` | `prototype` | `archived` — archived projects are excluded).
   A project with no `repos/<slug>/README.md` falls back to its workspace
   `projects/<slug>/README.md` (Agent Notes stripped).
3. Rebuild and serve over HTTP:

```bash
cd web
npm run build   # copies READMEs to dist/readme/, generates pages
npm run dev     # build + serve at http://localhost:8080
```

Serve over HTTP rather than opening `dist/index.html` via `file://`:
the README is fetched with `fetch()`, which browsers block on `file://`
(the page then shows a link to the raw `.md` asset instead).

## How a project page is composed

| Part | Source |
|---|---|
| Hero slide: emoji, name, `01 · Active` kicker | `data.json` + tag→emoji map in `src/build/index.js` |
| Hero tagline | Repo README's opening paragraph (falls back to `data.json` description) |
| Hero chips + `32 sections · 1,689 lines` | `data.json` tags; README stats counted at build |
| Hero Contents list | Generated in the browser from the loaded README's `##` headings |
| Article below the fold | Full repo README, fetched from `../readme/<slug>.md`, rendered with marked (`src/readme.js`) |
| Index cards | Emoji + name + tagline + status/tags |

Relative image/link URLs inside a README are rewritten at runtime to the
upstream GitHub repo (raw URLs for images, blob URLs for links; images that
404 upstream are hidden). Navigation: floating translucent back button,
theme toggle, prev/next footer, `←/→` arrow keys. Print stylesheet renders
the article. Without JavaScript, each page links to the raw Markdown asset.

## Notes / limits

- READMEs are treated as trusted content (they live in this workspace);
  marked passes raw HTML through, as GitHub rendering does.
- Dependencies: `marked` (copied into `dist/js/` and used both at build
  time for taglines and in the browser) and `http-server` (dev only).
