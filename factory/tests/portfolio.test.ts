import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createRepo, loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();

function entry(root: string, slug: string, data: Record<string, unknown>) {
  mkdirSync(join(root, 'projects', slug), { recursive: true });
  writeFileSync(join(root, 'projects', slug, 'data.json'), JSON.stringify(data));
}

describe('portfolio sync', () => {
  it('registers active projects, skips archived, and is idempotent', async () => {
    const harness = await loadModules();
    const root = mkdtempSync(join(tmpdir(), 'factory-portfolio-'));
    createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }, { dir: join(root, 'repos', 'active') });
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
