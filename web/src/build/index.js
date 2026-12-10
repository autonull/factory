/**
 * Static site generator — README.md is the content, data.json is display metadata.
 *
 * Each project page:
 *   1. hero slide  — name, tagline (README first paragraph), tags/status
 *                    (data.json-lite), contents list generated from README headings
 *   2. article     — the rest of README.md rendered to HTML, on scroll
 *
 * "## Agent Notes" sections are internal and never rendered.
 * All URLs are relative, so dist/ works from file://, any subpath, or any host.
 *
 * To publish project changes: edit projects/<slug>/README.md (and name/tags/
 * maturity in data.json if needed), then run `npm run build` in web/.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { Marked } from 'marked';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PROJECTS_DIR = join(ROOT, 'projects');
const SRC = resolve(ROOT, 'web/src');
const DIST = resolve(ROOT, 'web/dist');
const PUBLIC = resolve(ROOT, 'web/public');

const EXCLUDE_MATURITY = ['archived']; // underscores: opencode-spacegraph excluded
const MAX_TAGS = 6;

const marked = new Marked({ gfm: true, breaks: false });

const THEME_INIT = `<script>try{var t=localStorage.getItem('theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;}catch(e){}</script>`;
const FAVICON = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='20' fill='%230066cc'/%3E%3Ctext x='50' y='70' font-size='58' text-anchor='middle' fill='white' font-family='sans-serif' font-weight='bold'%3EP%3C/text%3E%3C/svg%3E`;

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Strip inline Markdown/HTML to plain text (metadata, ToC labels). */
function plainText(md) {
  return String(md)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(text, seen) {
  let slug = plainText(text).toLowerCase()
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .trim().replace(/\s+/g, '-').replace(/-+/g, '-');
  if (!slug) slug = 'section';
  let candidate = slug;
  let n = 1;
  while (seen.has(candidate)) candidate = `${slug}-${n++}`;
  seen.add(candidate);
  return candidate;
}

/** Remove every "## Agent Notes …" section (up to the next ## heading). */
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

/** ## / ### headings outside code fences, in document order. */
function extractToc(bodyMd) {
  const toc = [];
  const seen = new Set();
  let inFence = false;
  for (const line of bodyMd.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = line.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/);
    if (m) toc.push({ level: m[1].length, text: plainText(m[2]), id: slugify(m[2], seen) });
  }
  return toc;
}

/**
 * Render Markdown, then post-process: heading ids from the ToC,
 * scrollable table wrappers, safe external links, lazy images.
 */
function renderMd(md, toc = null) {
  let html = marked.parse(md);
  let i = 0;
  html = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_m, lvl, inner) => {
    const id = toc && toc[i] ? toc[i++].id : slugify(plainText(inner.replace(/<[^>]+>/g, '')), new Set());
    return `<h${lvl} id="${id}">${inner}</h${lvl}>`;
  });
  html = html
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>')
    .replace(/<a href="(https?:[^"]*)"/g, '<a href="$1" target="_blank" rel="noopener"')
    .replace(/<img(?![^>]*loading=)/g, '<img loading="lazy"')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '');
  return html;
}

/** Split README into H1 title, intro paragraphs (before first ##), and body. */
function splitReadme(md) {
  const lines = md.split('\n');
  const h1 = (md.match(/^#\s+(.+)$/m) || [])[1];
  const firstH2 = lines.findIndex(l => /^##\s+/.test(l));
  const pre = firstH2 === -1 ? lines : lines.slice(0, firstH2);
  const body = firstH2 === -1 ? '' : lines.slice(firstH2).join('\n');
  const blocks = [];
  let current = [];
  for (const line of pre) {
    if (/^#\s+/.test(line)) continue;
    if (!line.trim()) { if (current.length) blocks.push(current.join('\n')); current = []; }
    else current.push(line);
  }
  if (current.length) blocks.push(current.join('\n'));
  return { title: h1 ? plainText(h1) : '', taglineMd: blocks[0] || '', leadMd: blocks.slice(1).join('\n\n'), bodyMd: body };
}

function loadProjects() {
  const slugs = readdirSync(PROJECTS_DIR)
    .filter(name => !name.startsWith('.') && statSync(join(PROJECTS_DIR, name)).isDirectory())
    .sort();
  const projects = [];
  for (const slug of slugs) {
    const dir = join(PROJECTS_DIR, slug);
    const dataPath = join(dir, 'data.json');
    const readmePath = join(dir, 'README.md');
    if (!existsSync(dataPath) || !existsSync(readmePath)) continue;
    const data = JSON.parse(readFileSync(dataPath, 'utf-8'));
    if (EXCLUDE_MATURITY.includes(data.maturity)) continue;

    const readme = stripAgentNotes(readFileSync(readmePath, 'utf-8'));
    const { title, taglineMd, leadMd, bodyMd } = splitReadme(readme);
    const toc = extractToc(bodyMd);

    const taglinePlain = plainText(taglineMd)
      || plainText((data.description || '').split(/[.!?]/)[0]);
    const taglineHtml = taglineMd
      ? marked.parse(taglineMd).replace(/^\s*<p>/, '').replace(/<\/p>\s*$/, '')
      : esc(taglinePlain);
    const leadHtml = leadMd.trim() ? renderMd(leadMd) : '';
    const bodyHtml = bodyMd.trim() ? renderMd(bodyMd, toc) : '';

    projects.push({
      id: slug,
      name: data.name || title || slug,
      maturity: data.maturity || '',
      tags: Array.isArray(data.tags) ? data.tags : [],
      taglinePlain,
      taglineHtml,
      leadHtml,
      bodyHtml,
      toc,
      hasBody: Boolean(leadHtml || bodyHtml),
    });
  }
  return projects;
}

const themeToggle = `
    <button class="theme-toggle" type="button" data-theme-toggle aria-label="Toggle colour theme">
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

function renderIndex(projects) {
  const cards = projects.map((p, i) => `
    <a class="card" href="project/${p.id}.html" style="view-transition-name: card-${p.id};">
      <span class="card-num" aria-hidden="true">${num(i)}</span>
      <span class="card-name">${esc(p.name)}</span>
      <span class="card-tagline">${esc(p.taglinePlain)}</span>
      <span class="card-meta">${esc([cap(p.maturity), ...p.tags.slice(0, 3)].filter(Boolean).join(' · '))}</span>
    </a>`).join('');

  return `${head({ prefix: '', title: 'Projects', description: 'Project portfolio' })}
<body class="index-page">
  <h1 class="visually-hidden">Projects</h1>
  <div class="index-top">${themeToggle}</div>
  <main class="index-grid" aria-label="Projects">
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
  const toc = p.toc.length ? `
      <nav class="toc" aria-label="Contents">
        <h2 class="toc-title">Contents</h2>
        <ol class="toc-list">
          ${p.toc.map(t => `<li class="toc-item toc-item--${t.level}"><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}
        </ol>
      </nav>` : '';
  const article = p.hasBody ? `
  <article id="content" class="prose" aria-label="${esc(p.name)} details">
    ${p.leadHtml}${p.bodyHtml}
  </article>` : '';
  const footLink = (target, label, cls) => target
    ? `<a class="foot-link ${cls}" href="../project/${target.id}.html">${label}</a>`
    : `<span class="foot-link ${cls} is-disabled" aria-hidden="true">${label}</span>`;

  return `${head({ prefix: '../', title: p.name, description: p.taglinePlain })}
<body class="project-page" data-prev="${prev ? `../project/${prev.id}.html` : ''}" data-next="${next ? `../project/${next.id}.html` : ''}">
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="topbar">
    <a class="topbar-home" href="../index.html">← All projects</a>
    ${themeToggle}
  </header>

  <main id="main">
    <section class="hero" style="view-transition-name: card-${p.id};" aria-label="${esc(p.name)} overview">
      <p class="kicker"><span aria-hidden="true">${num(i)}</span>${p.maturity ? ` · ${esc(cap(p.maturity))}` : ''}</p>
      <h1>${esc(p.name)}</h1>
      <p class="tagline">${p.taglineHtml}</p>
      ${tags ? `<ul class="chips" aria-label="Tags">${tags}</ul>` : ''}
      ${toc}
      ${p.hasBody ? `<a class="scroll-cue" href="#content">Scroll to read <span aria-hidden="true">↓</span></a>` : ''}
    </section>
    ${article}
  </main>

  <footer class="pagefoot">
    ${footLink(prev, prev ? `← ${esc(prev.name)}` : '← Previous', 'foot-prev')}
    <a class="foot-link foot-home" href="../index.html">All projects</a>
    ${footLink(next, next ? `${esc(next.name)} →` : 'Next →', 'foot-next')}
  </footer>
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
  for (const dir of ['project', 'styles', 'js']) mkdirSync(join(DIST, dir), { recursive: true });

  for (const f of ['tokens.css', 'reset.css', 'main.css']) {
    copyFileSync(join(SRC, 'styles', f), join(DIST, 'styles', f));
  }
  copyFileSync(join(SRC, 'theme.js'), join(DIST, 'js', 'theme.js'));
  copyDir(PUBLIC, DIST);

  writeFileSync(join(DIST, 'index.html'), renderIndex(projects));
  projects.forEach((p, i) => writeFileSync(join(DIST, 'project', `${p.id}.html`), renderProject(p, i, projects)));

  console.log(`Built ${projects.length} projects to web/dist/`);
  for (const p of projects) {
    console.log(`  ${p.id}: toc=${p.toc.length} body=${p.hasBody ? 'yes' : 'intro only'}`);
  }
  console.log('Open web/dist/index.html, or run: cd web && npm run dev');
}

main();
