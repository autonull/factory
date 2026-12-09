/**
 * Build Configuration — Single source of truth for paths and settings
 */

import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../../..');

export const paths = {
  root: ROOT,
  projects: resolve(ROOT, 'projects'),
  src: resolve(__dirname, '..'),
  dist: resolve(__dirname, '../../dist'),
  public: resolve(__dirname, '../../public'),
  templates: resolve(__dirname, '../templates'),
};

export const build = {
  excludeMaturity: ['archived'],
  minSloganLength: 80,
  maxTagsOnSlide: 6,
  maxTagsOnIndex: 4,
  slideSections: {
    // Known bold headers in Agent Notes to prioritize
    priority: ['ultimate-potential', 'key-technical-assets', 'strategy'],
    // Section class mapping
    classMap: {
      'ultimate-potential': 'slide-vision',
      'key-technical-assets': 'slide-assets',
      'strategy': 'slide-strategy',
    },
    // Title mapping
    titleMap: {
      'ultimate-potential': 'Vision',
      'key-technical-assets': 'Key Technical Assets',
      'strategy': 'Strategy',
    },
  },
};

export const tags = {
  emojiMap: {
    'machine-learning': '🧠', 'neuroscience': '🧠', 'physics': '⚛️', 'hardware': '⚡',
    'experimental': '🧪', 'substrate-native': '🔬', 'webgl': '🎨', 'spatial-interface': '🌐',
    'graph-visualization': '📊', 'vision': '👁️', 'accessibility': '♿', 'self-correcting-ui': '🔧',
    'kotlin': '☕', 'text-analysis': '📝', 'rte': '⚙️', 'content-addressed': '🔗',
    'causal-reasoning': '🔗', 'agent-isolation': '🤖', 'typescript': '🌐', 'rust': '🦀',
    'python': '🐍', 'webgpu': '🎮', 'wasm': '⚡', 'local-first': '🏠', 'privacy': '🔒',
    'decentralized': '🌍', 'open-source': '📦',
  },
  fallback: ['🧠','🌐','⚡','🔬','📊','🛠️','🔒','📱','☁️','🎨'],
};

export const techCategories = [
  { key: 'languages', label: 'Languages' },
  { key: 'frameworks', label: 'Frameworks' },
  { key: 'runtime', label: 'Runtime' },
  { key: 'deployment', label: 'Deployment' },
  { key: 'build', label: 'Build' },
];

export const connectionGroups = [
  { key: 'dependsOn', label: 'Depends On' },
  { key: 'dependedBy', label: 'Depended By' },
  { key: 'compatibleWith', label: 'Compatible With' },
];