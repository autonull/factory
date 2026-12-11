/**
 * Static site generator — the repo README is the content page.
 *
 * Each project's repos/<slug>/README.md is copied verbatim to
 * dist/readme/<slug>.md as a static asset. The project page loads it
 * dynamically in the browser (marked, see src/readme.js), rendering it
 * below the first slide and generating the slide's Contents list from
 * its headings. Relative image/link URLs are rewritten at runtime to
 * the upstream GitHub repo (computed here per project).
 *
 * The first slide (hero) is generated at build time from data.json-lite
 * metadata (name, tags, maturity) plus the repo README's opening
 * paragraph as tagline. Serve over HTTP (`npm run dev`): fetch() of the
 * .md asset is blocked under file://, where the page shows a link to
 * the raw Markdown instead. No JS at all shows the same raw-Markdown link.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';
import { Marked } from 'marked';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const WEB = resolve(ROOT, 'web');
const PROJECTS_DIR = join(ROOT, 'projects');
const REPOS_DIR = join(ROOT, 'repos');
const SRC = join(WEB, 'src');
const DIST = join(WEB, 'dist');
const PUBLIC = join(WEB, 'public');

const EXCLUDE_MATURITY = ['archived']; // opencode-spacegraph excluded
const MAX_TAGS = 6;

const marked = new Marked({ gfm: true, breaks: false });

const THEME_INIT = `<script>try{var t=localStorage.getItem('theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;}catch(e){}</script>`;
const FAVICON = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='20' fill='%230066cc'/%3E%3Ctext x='50' y='70' font-size='58' text-anchor='middle' fill='white' font-family='sans-serif' font-weight='bold'%3EP%3C/text%3E%3C/svg%3E`;

// Restored from the pre-rebuild site (tag → emoji), extended for current tags.
const EMOJI_MAP = {
  'machine-learning': '🧠', 'neuroscience': '🧠', 'ai': '🧠', 'physics': '⚛️', 'hardware': '⚡',
  'experimental': '🧪', 'substrate-native': '🔬', 'scientific-program': '🔬', 'webgl': '🎨', 'spatial-interface': '🌐',
  'semantic-web': '🌐', 'graph-visualization': '📊', 'vision': '👁️', 'accessibility': '♿', 'self-correcting-ui': '🔧',
  'kotlin': '☕', 'text-analysis': '📝', 'nlp': '💬', 'rte': '⚙️', 'content-addressed': '🔗',
  'causal-reasoning': '🔗', 'agent-isolation': '🤖', 'ai-agent': '🤖', 'automation': '🤖', 'typescript': '🌐',
  'rust': '🦀', 'python': '🐍', 'webgpu': '🎮', 'wasm': '⚡', 'local-first': '🏠', 'privacy': '🔒',
  'decentralized': '🌍', 'open-source': '📦', 'knowledge-management': '📚', 'knowledge-graph': '🕸️',
  'mesh': '🕸️', 'nostr': '📡', 'measured-coordination': '📏', 'cognitive-systems': '🧠', 'symbolic-reasoning': '🔩',
  'event-sourced': '📜', 'bounded-cognition': '🎚️', 'nix': '❄️', 'nixos': '❄️', 'reasoning': '🧩',
  'datalog': '🗃️', 'sumo': '🦙', 'policy-engine': '⚖️', 'security': '🔒', 'supply-chain': '⛓️',
  'compliance': '📋', 'ai-governance': '⚖️', 'reproducible-builds': '🔁', 'coding-assistant': '⌨️',
  'developer-tools': '🛠️', 'auditable-ai': '🔍', 'bun': '🥟',
};
const EMOJI_FALLBACK = ['🧠', '🌐', '⚡', '🔬', '📊', '🛠️', '🔒', '📱', '☁️', '🎨'];

function primaryEmoji(tags) {
  for (const t of tags || []) if (EMOJI_MAP[t]) return EMOJI_MAP[t];
  const h = (tags || []).join('').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  return EMOJI_FALLBACK[h % EMOJI_FALLBACK.length];
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function plainText(md) {
  return String(md)
    .replace(/^\s*>\s?/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Stable heading slug — must match readme.js so prebuilt ToC anchors resolve. */
function headingId(text, seen) {
  let slug = String(text).toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .trim().replace(/\s+/g, '-').replace(/-+/g, '-');
  if (!slug) slug = 'section';
  let candidate = slug, n = 1;
  while (seen.has(candidate)) candidate = slug + '-' + (n++);
  seen.add(candidate);
  return candidate;
}

/**
 * Fence-aware scan of a repo README: H1 title, intro block, heading list,
 * heading counts. Headings are slugged in document order (h1–h4) so the
 * generated Contents list matches the ids readme.js assigns in the browser.
 */
function scanReadme(md) {
  const lines = md.split('\n');
  let inFence = false;
  let seenH1 = false;
  let intro = [];
  let introDone = false;
  const headings = [];
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const hm = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (hm) headings.push({ level: hm[1].length, text: plainText(hm[2]) });
    if (!seenH1) {
      if (/^#\s+/.test(line)) seenH1 = true;
      continue;
    }
    if (introDone) continue;
    if (/^#{1,6}\s+/.test(line)) { introDone = true; continue; }
    const t = line.trim();
    if (!t) { if (intro.length) introDone = true; continue; }
    if (/^!\[/.test(t) || /^<img\b/i.test(t) || /^<!--/.test(t)) continue; // skip badges/heroes/comments
    intro.push(line);
  }

  const seen = new Set();
  for (const h of headings) h.id = headingId(h.text, seen);
  const h2 = headings.filter(h => h.level === 2);
  const toc = h2.length ? h2 : headings.filter(h => h.level === 3);

  return {
    introMd: intro.join('\n').trim(),
    toc,
    h2Count: h2.length,
    lineCount: lines.length,
  };
}

/** Remove "## Agent Notes …" sections (fallback workspace READMEs only). */
function stripAgentNotes(md) {
  const out = [];
  let skipping = false;
  for (const line of md.split('\n')) {
    if (/^##\s+Agent Notes\b/i.test(line)) { skipping = true; continue; }
    if (skipping && /^##\s+/.test(line)) skipping = false;
    if (!skipping) out.push(line);
  }
  return out.join('\n');
}

function parseGitHub(url) {
  const m = String(url).match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

/**
 * Upstream GitHub bases used to rewrite the README's relative URLs.
 * Clone with .git → its origin + current branch. Plain directory →
 * most-cited github.com/<owner>/<repo> in the README via /HEAD/ URLs
 * (redirect to the default branch, no branch guessing).
 */
function upstreamBases(slug, repoDir, md) {
  try {
    if (existsSync(join(repoDir, '.git'))) {
      const remote = execFileSync('git', ['-C', repoDir, 'remote', 'get-url', 'origin'], { encoding: 'utf-8' }).trim();
      const gh = parseGitHub(remote);
      if (!gh) return null;
      let branch = 'main';
      try {
        branch = execFileSync('git', ['-C', repoDir, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf-8' }).trim() || 'main';
        if (branch === 'HEAD') branch = 'main';
      } catch { /* keep main */ }
      return {
        repoUrl: `https://github.com/${gh.owner}/${gh.repo}`,
        rawBase: `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${branch}/`,
        blobBase: `https://github.com/${gh.owner}/${gh.repo}/blob/${branch}/`,
      };
    }
  } catch { /* fall through to README scrape */ }

  const counts = new Map();
  for (const m of md.matchAll(/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g)) {
    if (m[1] === 'user-attachments') continue;
    const key = `${m[1]}/${m[2].replace(/\.git$/, '')}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  return {
    repoUrl: `https://github.com/${best[0]}`,
    rawBase: `https://github.com/${best[0]}/raw/HEAD/`,
    blobBase: `https://github.com/${best[0]}/blob/HEAD/`,
  };
}

function loadProjects() {
  const slugs = readdirSync(PROJECTS_DIR)
    .filter(name => !name.startsWith('.') && statSync(join(PROJECTS_DIR, name)).isDirectory())
    .sort();
  const projects = [];
  for (const slug of slugs) {
    const dir = join(PROJECTS_DIR, slug);
    const dataPath = join(dir, 'data.json');
    if (!existsSync(dataPath)) continue;
    const data = JSON.parse(readFileSync(dataPath, 'utf-8'));
    if (EXCLUDE_MATURITY.includes(data.maturity)) continue;

    const repoDir = join(REPOS_DIR, slug);
    const repoReadme = join(repoDir, 'README.md');
    let assetMd;
    let source = 'repos';
    let bases = null;
    if (existsSync(repoReadme)) {
      assetMd = readFileSync(repoReadme, 'utf-8'); // copied verbatim
      bases = upstreamBases(slug, repoDir, assetMd);
    } else {
      source = 'workspace';
      const ws = join(dir, 'README.md');
      assetMd = existsSync(ws) ? stripAgentNotes(readFileSync(ws, 'utf-8')) : '';
    }

    const scan = scanReadme(assetMd);
    const taglinePlain = plainText(scan.introMd)
      || plainText((data.description || '').split(/[.!?]/)[0]);
    const taglineHtml = scan.introMd && !/^\s*(>|<img)/.test(scan.introMd)
      ? marked.parse(scan.introMd).replace(/^\s*<p>/, '').replace(/<\/p>\s*$/, '')
      : esc(taglinePlain);

    const diff = Array.isArray(data.differentiators) ? data.differentiators : [];
    const tech = data.techStack || {};
    const lead = diff.find(d => d.evidenceClass === 'measured') || diff[0];

    projects.push({
      id: slug,
      name: data.name || slug,
      maturity: data.maturity || '',
      tags: Array.isArray(data.tags) ? data.tags : [],
      emoji: primaryEmoji(data.tags),
      taglinePlain,
      taglineHtml,
      assetMd,
      source,
      bases,
      toc: scan.toc,
      sections: scan.h2Count,
      lines: scan.lineCount,
      claims: diff.length,
      measured: diff.filter(d => d.evidenceClass === 'measured').length,
      leadClaim: lead?.claim || '',
      leadEvidence: lead?.evidenceClass || '',
      languages: Array.isArray(tech.languages) ? tech.languages : [],
      frameworks: Array.isArray(tech.frameworks) ? tech.frameworks : [],
      updated: data.updated || '',
      githubUrl: bases?.repoUrl || null,
      rel: {
        on: Array.isArray(data.dependsOn) ? data.dependsOn : [],
        by: Array.isArray(data.dependedBy) ? data.dependedBy : [],
      },
    });
  }

  // Resolve cross-project relationships to links inside this portfolio.
  const byId = new Map(projects.map(p => [p.id, p]));
  for (const p of projects) {
    const link = (ids, label) => ids
      .map(id => byId.get(id))
      .filter(t => t && t.id !== p.id)
      .map(t => ({ label, target: t }));
    p.related = [...link(p.rel.on, 'Built on'), ...link(p.rel.by, 'Used by')].slice(0, 4);
  }
  return projects;
}

const themeToggle = `
    <button class="chrome-btn theme-toggle" type="button" data-theme-toggle aria-label="Toggle colour theme">
      <svg class="icon-sun" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line></svg>
      <svg class="icon-moon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
    </button>`;

function head({ prefix, title, description }) {
  const desc = esc(description.length > 160 ? description.slice(0, 157).trimEnd() + '…' : description);
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="${desc}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${desc}">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fafafa">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d0d0d">
  <meta name="color-scheme" content="light dark">
  <title>${esc(title)}</title>
  <link rel="icon" href="${FAVICON}">
  ${THEME_INIT}
  <link rel="stylesheet" href="${prefix}styles/tokens.css">
  <link rel="stylesheet" href="${prefix}styles/reset.css">
  <link rel="stylesheet" href="${prefix}styles/main.css">
</head>`;
}

const num = i => String(i + 1).padStart(2, '0');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const stripScheme = url => String(url).replace(/^https?:\/\//, '');
const dateLabel = iso => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
};

function renderIndex(projects) {
  const cards = projects.map((p, i) => `
    <a class="card" href="project/${p.id}.html" style="view-transition-name: card-${p.id};">
      <span class="card-head">
        <span class="card-icon" aria-hidden="true">${p.emoji}</span>
        <span class="card-num" aria-hidden="true">${num(i)}</span>
      </span>
      <span class="card-name">${esc(p.name)}</span>
      <span class="card-tagline">${esc(p.taglinePlain)}</span>
      ${p.leadClaim ? `<span class="card-claim"><span class="card-flag card-flag--${esc(p.leadEvidence || 'asserted')}">${esc(cap(p.leadEvidence))}</span>${esc(p.leadClaim)}</span>` : ''}
      <span class="card-foot">
        <span class="card-status">${esc(cap(p.maturity))}</span>
        ${p.claims ? `<span class="card-proof" title="Differentiators graded measured by evidence class">${p.measured}/${p.claims} measured</span>` : ''}
      </span>
    </a>`).join('');

  return `${head({ prefix: '', title: 'Portfolio', description: 'Research systems that make computation legible: reasoning, verification, and interfaces that explain themselves.' })}
<body class="index-page">
  <a class="skip-link" href="#projects">Skip to projects</a>
  <header class="index-head">
    <div class="index-brand">
      <h1>Portfolio</h1>
      <p class="index-lede">${projects.length} research systems that make computation legible — reasoning, verification, and interfaces that explain themselves.</p>
    </div>
    ${themeToggle}
  </header>
  <main class="index-grid" id="projects" aria-label="Projects">
    ${cards}
  </main>
  <script src="js/theme.js"></script>
</body>
</html>`;
}

function renderProject(p, i, projects) {
  const prev = projects[i - 1];
  const next = projects[i + 1];
  const tags = p.tags.slice(0, MAX_TAGS)
    .map(t => `<li class="chip">${esc(t)}</li>`).join('');
  const footLink = (target, label, cls) => target
    ? `<a class="foot-link ${cls}" href="../project/${target.id}.html">${label}</a>`
    : `<span class="foot-link ${cls} is-disabled" aria-hidden="true">${label}</span>`;
  const config = JSON.stringify({
    mdUrl: `../readme/${p.id}.md`,
    rawBase: p.bases?.rawBase || '',
    blobBase: p.bases?.blobBase || '',
  });

  const tocHtml = p.toc.length ? `
        <nav class="toc" aria-labelledby="toc-title">
          <h2 class="toc-title" id="toc-title">On this page</h2>
          <ol class="toc-list" id="toc-list">
            ${p.toc.map(h => `<li class="toc-item toc-item--${h.level}"><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`).join('\n            ')}
          </ol>
        </nav>` : '';

  const stack = [...new Set([...p.languages, ...p.frameworks])].slice(0, 5);
  const facts = [
    p.githubUrl ? `<li><span class="fact-key">Source</span><a class="fact-val" href="${esc(p.githubUrl)}" target="_blank" rel="noopener" title="${esc(stripScheme(p.githubUrl))}">${esc(stripScheme(p.githubUrl).replace(/^github\.com\//, ''))} ↗</a></li>` : '',
    p.updated ? `<li><span class="fact-key">Updated</span><span class="fact-val"><time datetime="${esc(p.updated)}">${esc(dateLabel(p.updated))}</time></span></li>` : '',
    stack.length ? `<li><span class="fact-key">Stack</span><span class="fact-val">${esc(stack.join(' · '))}</span></li>` : '',
    p.claims ? `<li><span class="fact-key">Evidence</span><span class="fact-val">${p.measured} measured of ${p.claims} claims</span></li>` : '',
    p.sections ? `<li><span class="fact-key">Scope</span><span class="fact-val">${p.sections} sections · ${p.lines.toLocaleString('en-GB')} lines</span></li>` : '',
    ...p.related.map(r => `<li><span class="fact-key">${esc(r.label)}</span><a class="fact-val" href="../project/${r.target.id}.html">${esc(r.target.name)}</a></li>`),
    `<li><span class="fact-key">Markdown</span><a class="fact-val" href="../readme/${p.id}.md">Raw README ↗</a></li>`,
  ].filter(Boolean).join('\n            ');

  return `${head({ prefix: '../', title: p.name, description: p.taglinePlain })}
<body class="project-page" data-prev="${prev ? `../project/${prev.id}.html` : ''}" data-next="${next ? `../project/${next.id}.html` : ''}">
  <div class="progress" aria-hidden="true"></div>
  <a class="skip-link" href="#readme">Skip to README</a>

  <div class="chrome">
    <a class="chrome-btn back-btn" href="../index.html" aria-label="All projects">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
      <span>All projects</span>
    </a>
    ${themeToggle}
  </div>

  <main id="main">
    <section class="hero" style="view-transition-name: card-${p.id};" aria-label="${esc(p.name)} overview">
      <div class="hero-grid">
        <div class="hero-main">
          <p class="kicker"><span class="hero-emoji" aria-hidden="true">${p.emoji}</span><span aria-hidden="true">${num(i)}</span>${p.maturity ? ` · ${esc(cap(p.maturity))}` : ''}</p>
          <h1>${esc(p.name)}</h1>
          <p class="tagline">${p.taglineHtml}</p>
          ${tags ? `<ul class="chips" aria-label="Tags">${tags}</ul>` : ''}
        </div>
        <aside class="hero-side" aria-label="Project details">
          <div class="hero-facts">
            <h2 class="side-title">Details</h2>
            <ul class="facts">
            ${facts}
            </ul>
          </div>
        </aside>
      </div>
      ${tocHtml}
      <a class="scroll-cue" href="#readme">Read the full README <span aria-hidden="true">↓</span></a>
    </section>

    <article class="prose" id="readme" aria-label="${esc(p.name)} README">
      <p class="readme-loading">Loading the full README…</p>
      <noscript><p>This page renders the project README with JavaScript. <a href="../readme/${p.id}.md">Read the raw Markdown file</a>.</p></noscript>
    </article>
  </main>

  <footer class="pagefoot">
    ${footLink(prev, prev ? `← ${esc(prev.name)}` : '← Previous', 'foot-prev')}
    <a class="foot-link foot-top" href="#main">Top ↑</a>
    ${footLink(next, next ? `${esc(next.name)} →` : 'Next →', 'foot-next')}
  </footer>
  <script>window.__README__ = ${config};</script>
  <script src="../js/marked.js"></script>
  <script src="../js/readme.js"></script>
  <script src="../js/theme.js"></script>
</body>
</html>`;
}

function copyDir(src, dest) {
  if (!existsSync(src)) return;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else copyFileSync(from, to);
  }
}

function main() {
  const projects = loadProjects();

  rmSync(DIST, { recursive: true, force: true });
  for (const dir of ['project', 'styles', 'js', 'readme']) mkdirSync(join(DIST, dir), { recursive: true });

  for (const f of ['tokens.css', 'reset.css', 'main.css']) {
    copyFileSync(join(SRC, 'styles', f), join(DIST, 'styles', f));
  }
  copyFileSync(join(SRC, 'theme.js'), join(DIST, 'js', 'theme.js'));
  copyFileSync(join(SRC, 'readme.js'), join(DIST, 'js', 'readme.js'));
  const markedUmd = join(WEB, 'node_modules/marked/lib/marked.umd.js');
  if (!existsSync(markedUmd)) {
    console.error('marked UMD build not found — run `npm install` in web/ first.');
    process.exit(1);
  }
  copyFileSync(markedUmd, join(DIST, 'js', 'marked.js'));
  copyDir(PUBLIC, DIST);

  for (const p of projects) {
    writeFileSync(join(DIST, 'readme', `${p.id}.md`), p.assetMd);
  }

  writeFileSync(join(DIST, 'index.html'), renderIndex(projects));
  projects.forEach((p, i) => writeFileSync(join(DIST, 'project', `${p.id}.html`), renderProject(p, i, projects)));

  console.log(`Built ${projects.length} projects to web/dist/ (READMEs copied to dist/readme/)`);
  for (const p of projects) {
    console.log(`  ${p.id}: source=${p.source} sections=${p.sections} lines=${p.lines} upstream=${p.bases ? 'github' : 'none'} emoji=${p.emoji}`);
  }
  console.log('Serve over HTTP: cd web && npm run dev  (fetch() is blocked under file://)');
}

main();
