/**
 * HTML Templates — Render functions for index and project pages
 */

import { techCategories, connectionGroups } from './config.js';

export function renderIndexPage(projects) {
  const cards = projects.map(p => `
    <a class="index-card" href="project/${p.id}.html" data-slug="${p.id}" style="view-transition-name: project-card-${p.id};">
      <span class="card-icon" aria-hidden="true">${p.primaryEmoji || '📦'}</span>
      <span class="card-name">${escapeHtml(p.name)}</span>
      <span class="card-slogan">${escapeHtml(p.slogan)}</span>
    </a>
  `).join('');

  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="Project portfolio — tactical operations board for project-opportunity portfolio management">
  <title>Portfolio</title>
  <link rel="stylesheet" href="/styles/main.css">
</head>
<body class="index-page">
  <main id="main" class="index-grid" role="list" aria-label="Projects">
    ${cards}
  </main>
  <script src="/js/main.js"></script>
</body></html>`;
}

export function renderProjectPage(project, allSlugs) {
  const currentIndex = allSlugs.indexOf(project.id);
  const prevSlug = currentIndex > 0 ? allSlugs[currentIndex - 1] : null;
  const nextSlug = currentIndex < allSlugs.length - 1 ? allSlugs[currentIndex + 1] : null;

  const diffCards = renderDifferentiators(project);
  const techHtml = renderTechStack(project);
  const connHtml = renderConnections(project);
  const timelineHtml = renderTimeline(project);
  const agentNotesHtml = project.agentNotes ? `<div class="agent-notes">${escapeHtml(project.agentNotes)}</div>` : '';
  const tagsHtml = renderTags(project);

  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="${escapeHtml(project.description)}">
  <title>${escapeHtml(project.name)}</title>
  <link rel="stylesheet" href="/styles/main.css">
</head>
<body class="project-page">
  <a href="#main" class="skip-link">Skip to main content</a>

  <header class="project-header" role="banner">
    <nav class="project-nav" data-project-nav aria-label="Project navigation">
      ${prevSlug ? `<a class="nav-btn prev" href="project/${prevSlug}.html" aria-label="Previous project" style="view-transition-name: project-slide-${prevSlug};">‹</a>` : '<button class="nav-btn prev" disabled aria-label="Previous project">‹</button>'}
      ${nextSlug ? `<a class="nav-btn next" href="project/${nextSlug}.html" aria-label="Next project" style="view-transition-name: project-slide-${nextSlug};">›</a>` : '<button class="nav-btn next" disabled aria-label="Next project">›</button>'}
    </nav>
    <button class="theme-toggle" data-theme-toggle aria-label="Toggle theme">
      <svg class="sun-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>
      <svg class="moon-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
    </button>
  </header>

  <main id="main" class="project-main" role="main">
    <section class="project-slide" style="view-transition-name: project-slide-${project.id};" aria-label="Project overview">
      <h1 class="slide-name">${escapeHtml(project.name)}</h1>
      <div class="slide-content">
        ${project.slideContent}
      </div>
      ${project.hasDiagram ? `
      <div class="slide-diagram">
        <img src="/diagrams/${project.id}.svg" alt="${escapeHtml(project.name)} architecture diagram" loading="lazy" width="900" height="600">
      </div>` : ''}
      <div class="slide-tags">
        ${tagsHtml}
      </div>
      <div class="scroll-indicator">
        <span>Scroll for details</span>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"></path><path d="M19 12l-7 7-7-7"></path></svg>
      </div>
    </section>

    <div class="project-details" aria-label="Project details">
      <section class="detail-section">
        <h2 class="section-title">Overview</h2>
        <div class="section-content"><p>${escapeHtml(project.description)}</p></div>
      </section>

      ${diffCards ? `
      <section class="detail-section">
        <h2 class="section-title">Differentiators</h2>
        <div class="diff-grid">${diffCards}</div>
      </section>` : ''}

      ${techHtml ? `
      <section class="detail-section">
        <h2 class="section-title">Tech Stack</h2>
        <div class="tech-grid">${techHtml}</div>
      </section>` : ''}

      ${connHtml ? `
      <section class="detail-section">
        <h2 class="section-title">Connections</h2>
        <div class="connections">${connHtml}</div>
      </section>` : ''}

      <section class="detail-section">
        <h2 class="section-title">Timeline</h2>
        <div class="timeline">${timelineHtml}</div>
      </section>

      ${agentNotesHtml ? `
      <section class="detail-section">
        <h2 class="section-title">Agent Notes</h2>
        ${agentNotesHtml}
      </section>` : ''}
    </div>
  </main>

  <script src="/js/project.js"></script>
  <script>
    window.__PROJECT__ = ${JSON.stringify(project)};
    window.__ALL_SLUGS__ = ${JSON.stringify(allSlugs)};
  </script>
</body></html>`;
}

function renderDifferentiators(project) {
  if (!project.differentiators?.length) return '';
  return project.differentiators.map((diff, i) => `
    <article class="diff-card" tabindex="0" role="button" data-diff-index="${i}" aria-label="View details for: ${escapeHtml(diff.claim).slice(0, 50)}...">
      <p class="diff-claim">${escapeHtml(diff.claim)}</p>
      <div class="diff-meta">
        <span class="evidence-badge ${diff.evidenceClass}">${diff.evidenceClass}</span>
        ${diff.evidenceRef ? `<span class="diff-source">${escapeHtml(diff.evidenceRef)}</span>` : ''}
        ${diff.since ? `<span class="diff-since">${diff.since}</span>` : ''}
      </div>
    </article>
  `).join('');
}

function renderTechStack(project) {
  if (!project.techStack) return '';
  return techCategories.map(({ key, label }) => {
    const items = project.techStack[key];
    if (!items?.length) return '';
    const arr = Array.isArray(items) ? items : [items];
    return `
      <div class="tech-category">
        <h4>${label}</h4>
        <div class="tech-list">
          ${arr.map(item => `<span class="tech-item">${escapeHtml(item)}</span>`).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function renderConnections(project) {
  return connectionGroups.map(({ key, label }) => {
    const items = project[key];
    if (!items?.length) return '';
    return `
      <div class="connection-group">
        <div class="connection-label">${label}</div>
        <div class="connection-list">
          ${items.map(item => `<span class="connection-item">${escapeHtml(item)}</span>`).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function renderTimeline(project) {
  const items = [
    { date: project.created, title: 'Project Created', desc: 'Initial project entry' },
  ];
  if (project.updated && project.updated !== project.created) {
    items.push({ date: project.updated, title: 'Last Updated', desc: 'Project data refreshed' });
  }
  if (project.agentNotes) {
    project.agentNotes.split('\n').forEach(line => {
      const match = line.match(/^(\d{4}-\d{2}-\d{2}):\s*(.+)/);
      if (match) items.push({ date: match[1], title: 'Agent Note', desc: match[2] });
    });
  }
  return items.map(item => `
    <div class="timeline-item">
      <span class="timeline-date">${item.date}</span>
      <div class="timeline-content">
        <div class="timeline-title">${escapeHtml(item.title)}</div>
        <div class="timeline-desc">${escapeHtml(item.desc)}</div>
      </div>
    </div>
  `).join('');
}

function renderTags(project) {
  const tags = (project.tags || []).slice(0, 6).map(tag => 
    `<span class="tag-pill">${escapeHtml(tag)}</span>`
  ).join('');
  const maturity = project.maturity ? `<span class="tag-pill muted">maturity: ${project.maturity}</span>` : '';
  return tags + maturity;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}