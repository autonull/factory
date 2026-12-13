import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();

function repo(path: string) {
  mkdirSync(path, { recursive: true });
  execFileSync('git', ['init', '--quiet', path]);
  execFileSync('git', ['-C', path, 'config', 'user.email', 'factory@test']);
  execFileSync('git', ['-C', path, 'config', 'user.name', 'Factory Test']);
  writeFileSync(join(path, 'TODO.md'), '# Task\n- [ ] do\n');
  execFileSync('git', ['-C', path, 'add', '-A']);
  execFileSync('git', ['-C', path, 'commit', '--quiet', '-m', 'initial']);
  execFileSync('git', ['-C', path, 'checkout', '--quiet', '-b', 'factory-test']);
}

function entry(root: string, slug: string, data: Record<string, unknown>) {
  mkdirSync(join(root, 'projects', slug), { recursive: true });
  writeFileSync(join(root, 'projects', slug, 'data.json'), JSON.stringify(data));
}

describe('portfolio sync', () => {
  it('registers active projects, skips archived, and is idempotent', async () => {
    const harness = await loadModules();
    const root = mkdtempSync(join(tmpdir(), 'factory-portfolio-'));
    repo(join(root, 'repos', 'active'));
    entry(root, 'active', {
      id: 'active',
      name: 'Active Project',
      maturity: 'active',
      repo: '/stale/path',
    });
    entry(root, 'archived', {
      id: 'archived',
      name: 'Archived Project',
      maturity: 'archived',
    });

    const { syncPortfolioProjects } = await import('../apps/backend/src/projects/portfolio');
    const first = syncPortfolioProjects(root);
    expect(first.registered).toEqual(['active']);
    expect(first.skipped).toEqual(['archived: archived']);

    const project = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.name, 'Active Project'))
      .get()!;
    expect(project.repoPath).toBe(join(root, 'repos', 'active'));
    expect(harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.projectId, project.id))
      .all()).toHaveLength(0);

    syncPortfolioProjects(root);
    expect(harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.projectId, project.id))
      .all()).toHaveLength(0);
  });
});
