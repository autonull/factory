/**
 * Main Build Script — Orchestrates the static site generation
 */

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync, copyFileSync, rmSync } from 'fs';
import { resolve, join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { build as esbuild } from 'esbuild';

import { paths, build as buildConfig } from './config.js';
import { getProjectData, extractNarrativeSections, buildSlideContent } from './content.js';
import { renderIndexPage, renderProjectPage } from './templates.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log('Building static site...');

  // Clean and create dist directories
  if (existsSync(paths.dist)) {
    rmSync(paths.dist, { recursive: true });
  }
  for (const dir of ['project', 'diagrams', 'styles', 'js']) {
    mkdirSync(join(paths.dist, dir), { recursive: true });
  }

  // Load all projects
  const projects = loadProjects();

  // Bundle JS and copy static assets
  await Promise.all([
    bundleJS(),
    copyStaticAssets(),
  ]);

  // Generate pages
  for (const project of projects) {
    // Build slide content from narrative
    const narrative = extractNarrativeSections(project.readme);
    project.slideContent = buildSlideContent(project, narrative, buildConfig);
  }

  generateIndexPage(projects);
  for (const project of projects) {
    generateProjectPage(project, projects.map(p => p.id));
  }

  // Generate placeholder diagrams for projects without diagrams
  for (const project of projects) {
    if (!project.hasDiagram) {
      writeFileSync(join(paths.dist, 'diagrams', `${project.id}.svg`), placeholderSvg(project.id));
    }
  }

  console.log(`Built ${projects.length} projects to ${paths.dist}/`);
  console.log(`Open ${paths.dist}/index.html in browser`);
}

function loadProjects() {
  const slugs = readdirSync(paths.projects)
    .filter(name => statSync(join(paths.projects, name)).isDirectory() && !name.startsWith('.'))
    .sort();

  const projects = [];
  for (const slug of slugs) {
    const projectDir = join(paths.projects, slug);
    const project = getProjectData(projectDir);
    if (project && !buildConfig.excludeMaturity.includes(project.maturity)) {
      projects.push(project);
    }
  }
  return projects;
}

async function bundleJS() {
  await esbuild({
    entryPoints: [join(paths.src, 'main.js'), join(paths.src, 'project.js')],
    outdir: join(paths.dist, 'js'),
    bundle: true,
    format: 'esm',
    target: 'es2020',
    minify: true,
    splitting: false,
  });
}

function copyStaticAssets() {
  copyDir(paths.public, paths.dist);
  copyDir(join(paths.src, 'styles'), join(paths.dist, 'styles'));
}

function copyDir(src, dest) {
  if (!existsSync(src)) return;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const srcPath = join(src, entry.name);
    const destPath = join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      copyFileSync(srcPath, destPath);
    }
  }
}

function generateIndexPage(projects) {
  const html = renderIndexPage(projects);
  writeFileSync(join(paths.dist, 'index.html'), html);
}

function generateProjectPage(project, allSlugs) {
  const html = renderProjectPage(project, allSlugs);
  writeFileSync(join(paths.dist, 'project', `${project.id}.html`), html);
}

function placeholderSvg(slug) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
  <rect width="100%" height="100%" fill="#f5f5f5"/>
  <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="system-ui" font-size="16" fill="#999">No diagram for ${slug}</text>
  <text x="50%" y="60%" dominant-baseline="middle" text-anchor="middle" font-family="system-ui" font-size="12" fill="#ccc">Add diagram.mmd or mermaid block in README.md</text>
</svg>`;
}

main().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});