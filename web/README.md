# Portfolio Website

Professional static site for showing the projects in `../projects/`.
Each project's content page is its real repo README: `../repos/<slug>/README.md`,
copied verbatim to `dist/readme/<slug>.md` and rendered dynamically in the
browser below a compact first screen. No framework.

The index is a single-screen card grid: six projects fit one viewport at
common desktop sizes, with no page scroll. Each card gives the name, a
one-line purpose, the top measured claim, maturity, and evidence ratio.
Project pages open with a compact hero (title, tagline, tags), the full
Contents list, and clickable details (source, updated, stack, evidence,
related projects, raw README). The README transclusion starts directly
below that hero.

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
| Hero: emoji, name, `01 · Active` kicker | `data.json` + tag→emoji map in `src/build/index.js` |
| Hero tagline | Repo README's opening paragraph (falls back to `data.json` description) |
| Hero chips | `data.json` tags |
| Contents list | `##` headings, slugged and prebuilt at build time (`src/build/index.js`), repaired and scroll-spy'd in the browser (`src/readme.js`) |
| Clickable details | GitHub source, update date, tech stack, evidence ratio, related portfolio projects, raw Markdown |
| Article below the hero | Full repo README, fetched from `../readme/<slug>.md`, rendered with marked |
| Index cards | Emoji, name, tagline, top measured claim, maturity, evidence ratio |

Relative image/link URLs inside a README are rewritten at runtime to the
upstream GitHub repo (raw URLs for images, blob URLs for links; images that
404 upstream are hidden). Navigation: floating back button, theme toggle,
prev/next footer, `←/→` arrow keys, anchored section headings, and a
reading-progress line. Print stylesheet renders the article. Without
JavaScript, each page still shows the full Contents list and links to the
raw Markdown asset.

## Notes / limits

- READMEs are treated as trusted content (they live in this workspace);
  marked passes raw HTML through, as GitHub rendering does.
- Dependencies: `marked` (copied into `dist/js/` and used both at build
  time for taglines and in the browser) and `http-server` (dev only).
