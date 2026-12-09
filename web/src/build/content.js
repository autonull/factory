/**
 * Content Extraction — Parse project data and README into structured content
 */

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { tags, build } from './config.js';

export function extractAgentNotes(readme) {
  const lines = readme.split('\n');
  const notes = [];
  let inAgentNotes = false;
  for (const line of lines) {
    if (line.trim().startsWith('## Agent Notes')) { inAgentNotes = true; continue; }
    if (inAgentNotes && line.trim().startsWith('## ')) break;
    if (inAgentNotes && line.trim()) notes.push(line.trim());
  }
  return notes.join('\n');
}

export function extractNarrativeSections(readme) {
  const sections = {};

  // Extract bold headers from Agent Notes (e.g., **Ultimate potential**:)
  const boldRegex = /\*\*([^*]+)\*\*:/g;
  let match;
  const boldHeaders = [];
  while ((match = boldRegex.exec(readme)) !== null) {
    boldHeaders.push({ key: match[1].trim(), index: match.index });
  }

  for (let i = 0; i < boldHeaders.length; i++) {
    const start = boldHeaders[i].index + boldHeaders[i].key.length + 4; // **key**:
    const end = i + 1 < boldHeaders.length ? boldHeaders[i + 1].index : readme.length;
    const content = readme.slice(start, end).trim();
    if (content) {
      const key = boldHeaders[i].key.toLowerCase().replace(/\s+/g, '-');
      sections[key] = content;
    }
  }

  // Also extract ## headers from main README body
  const lines = readme.split('\n');
  let currentSection = null;
  let content = [];
  for (const line of lines) {
    const h2Match = line.match(/^##\s+(.+)$/);
    if (h2Match) {
      if (currentSection) {
        sections[currentSection] = content.join('\n').trim();
      }
      currentSection = h2Match[1].trim().toLowerCase().replace(/\s+/g, '-');
      content = [];
      continue;
    }
    if (currentSection) {
      content.push(line);
    }
  }
  if (currentSection) {
    sections[currentSection] = content.join('\n').trim();
  }

  return sections;
}

export function buildSlideContent(project, narrative, config) {
  const { priority, classMap, titleMap } = config.slideSections;
  const parts = [];

  // Priority sections first (from Agent Notes bold headers)
  for (const key of priority) {
    if (narrative[key]) {
      parts.push(renderSlideSection(key, narrative[key], classMap, titleMap));
    }
  }

  // Other ## header sections (excluding known ones)
  const knownKeys = [...priority, 'agent-notes', 'agent-notes-updated'];
  for (const [key, content] of Object.entries(narrative)) {
    if (knownKeys.includes(key)) continue;
    if (content && content.length > 50) {
      parts.push(renderSlideSection(key, content, classMap, titleMap));
    }
  }

  // Fallback
  if (parts.length === 0) {
    const firstNote = project.agentNotes?.split('\n')[0] || '';
    parts.push(`<div class="slide-desc"><p>${escapeHtml(project.description)}</p>${firstNote ? `<p>${escapeHtml(firstNote)}</p>` : ''}</div>`);
  }

  return parts.join('');
}

function renderSlideSection(key, content, classMap, titleMap) {
  const cssClass = classMap[key] || 'slide-section';
  const title = titleMap[key] || key.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return `<div class="${cssClass}"><h2>${escapeHtml(title)}</h2><div class="section-text">${escapeHtml(content)}</div></div>`;
}

export function getPrimaryEmoji(projectTags) {
  for (const t of projectTags || []) {
    if (tags.emojiMap[t]) return tags.emojiMap[t];
  }
  const h = (projectTags || []).join('').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  return tags.fallback[h % tags.fallback.length];
}

export function getTagEmoji(tag) {
  return tags.emojiMap[tag] || '';
}

export function generateSlogan(desc, maxLen = 80) {
  if (!desc) return '';
  const s = desc.split(/[.!?]/)[0].trim();
  return s.length <= maxLen ? s : s.slice(0, maxLen - 3) + '...';
}

export function getProjectData(projectDir) {
  const dataPath = join(projectDir, 'data.json');
  const readmePath = join(projectDir, 'README.md');

  if (!existsSync(dataPath)) return null;

  const data = JSON.parse(readFileSync(dataPath, 'utf-8'));
  const readme = existsSync(readmePath) ? readFileSync(readmePath, 'utf-8') : '';

  return {
    ...data,
    readme,
    agentNotes: extractAgentNotes(readme),
    slogan: generateSlogan(data.description, build.minSloganLength),
    primaryEmoji: getPrimaryEmoji(data.tags),
    hasDiagram: existsSync(join(projectDir, 'diagram.mmd')) || readme.includes('```mermaid'),
  };
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}