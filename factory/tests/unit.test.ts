import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectCompletion } from '../apps/backend/src/orchestration/completion';
import { classifyError } from '../apps/backend/src/models/classify';
import { promptTemplate } from '../apps/backend/src/prompts/build';
import { render } from '../apps/backend/src/prompts/render';
import { mergeProjectConfig, type Task } from '@factory/shared';

const task = (path: string): Task => ({
  id: 't',
  projectId: 'p',
  kind: 'todo',
  path,
  maintenanceJobId: null,
  queuePosition: 0,
  status: 'pending',
  continuationCount: 0,
  reviewCount: 0,
  failureCount: 0,
  executionCount: 0,
  currentExecutionId: null,
  meta: {},
  createdAt: null,
  updatedAt: null,
});

describe('completion detection', () => {
  it('prefers the explicit marker over unchecked boxes', () => {
    const repo = createRepo({
      'TODO.md': '# Task\n- [ ] still open\n<!-- factory:status: complete -->\n',
    });
    expect(detectCompletion(repo, task('TODO.md'))).toMatchObject({
      complete: true,
      signal: 'marker',
    });
  });

  it('accepts DONE markers and all-checked boxes', () => {
    expect(detectCompletion(createRepo({ 'TODO.md': '**DONE**\n' }), task('TODO.md')).complete)
      .toBe(true);
    expect(detectCompletion(createRepo({ 'TODO.md': '- [x] one\n- [X] two\n' }), task('TODO.md')))
      .toMatchObject({ complete: true, signal: 'checkbox' });
  });

  it('does not complete partial checklists or missing files', () => {
    expect(detectCompletion(createRepo({ 'TODO.md': '- [x] one\n- [ ] two\n' }), task('TODO.md')))
      .toMatchObject({ complete: false, signal: 'none' });
    expect(detectCompletion(createRepo({}), task('missing.md')))
      .toMatchObject({ complete: false });
  });
});

describe('prompt rendering', () => {
  it('replaces known variables and clears unknown ones', () => {
    expect(render('a={{a}} b={{ b }} c={{missing}}', { a: '1', b: '2' }))
      .toBe('a=1 b=2 c=');
  });

  it('uses project prompt overrides and falls back to built-ins', () => {
    const project = (config = {}) => ({ config: mergeProjectConfig(config) });
    expect(promptTemplate(project({ continuationPrompt: 'custom {{task.path}}' }), 'continue'))
      .toBe('custom {{task.path}}');
    expect(promptTemplate(project({ reviewPrompt: 'review it' }), 'review'))
      .toBe('review it');
    expect(promptTemplate(project({ reviewPrompt: '   ' }), 'review'))
      .toContain('Review the work');
    expect(promptTemplate(project({ maintenancePrompt: 'clean up' }), 'maintenance'))
      .toBe('clean up');
    expect(promptTemplate(project(), 'continue'))
      .toContain('autonomous software factory');
  });
});

describe('failure classification', () => {
  it('distinguishes provider, network, and coding failures', () => {
    expect(classifyError('429 too many requests')).toBe('rate_limit');
    expect(classifyError('ECONNREFUSED')).toBe('network');
    expect(classifyError('model not found')).toBe('model_unavailable');
    expect(classifyError('TypeError: x is undefined')).toBe('coding');
  });
});

function createRepo(files: Record<string, string>) {
  const repo = mkdtempSync(join(tmpdir(), 'factory-unit-'));
  for (const [name, content] of Object.entries(files)) {
    const path = join(repo, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, content);
  }
  return repo;
}
