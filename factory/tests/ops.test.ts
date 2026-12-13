import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { BackupInfo, EventRecord } from '@factory/shared';
import { createRepo, loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();
process.env.BACKUP_DIR = mkdtempSync(join(tmpdir(), 'factory-backups-'));
process.env.BACKUP_KEEP = '1';

describe('activity history', () => {
  it('filters events by project, level, type, and search', async () => {
    const harness = await loadModules();
    const first = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# A\n- [ ] one\n' }),
    });
    const second = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# B\n- [ ] two\n' }),
    });

    harness.eventLog.append({
      type: 'task.started',
      level: 'info',
      projectId: first.id,
      payload: { path: 'TODO.md' },
    });
    harness.eventLog.append({
      type: 'execution.failed',
      level: 'error',
      projectId: second.id,
      payload: { error: 'provider exploded' },
    });

    const all = harness.methods.callMethod('event.list', { limit: 10 }) as EventRecord[];
    expect(all.map((event) => event.type)).toEqual(['execution.failed', 'task.started']);

    const errors = harness.methods.callMethod('event.list', { level: 'error' }) as EventRecord[];
    expect(errors.map((event) => event.type)).toEqual(['execution.failed']);

    const project = harness.methods.callMethod('event.list', {
      projectId: first.id,
    }) as EventRecord[];
    expect(project.map((event) => event.type)).toEqual(['task.started']);

    const searched = harness.methods.callMethod('event.list', {
      search: 'provider exploded',
    }) as EventRecord[];
    expect(searched.map((event) => event.type)).toEqual(['execution.failed']);

    const typed = harness.methods.callMethod('event.list', {
      type: 'task.st',
    }) as EventRecord[];
    expect(typed.map((event) => event.type)).toEqual(['task.started']);
  });
});

describe('bulk task add', () => {
  it('adds new tasks, skips known paths, and keeps queue positions', async () => {
    const harness = await loadModules();
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'README.md': '# Queue\n' }),
    });
    harness.methods.callMethod('task.create', {
      projectId: project.id,
      path: 'TODO-a.md',
    });
    const result = harness.methods.callMethod('task.createMany', {
      projectId: project.id,
      paths: ['TODO-a.md', 'TODO-b.md', 'TODO-b.md'],
    }) as {
      created: Array<{ path: string; queuePosition: number }>;
      skipped: Array<{ path: string; reason: string }>;
    };
    expect(result.created.map((task) => task.path)).toEqual(['TODO-b.md']);
    expect(result.created[0]?.queuePosition).toBe(1);
    expect(result.skipped).toEqual([
      { path: 'TODO-a.md', reason: 'already_queued' },
      { path: 'TODO-b.md', reason: 'already_queued' },
    ]);
  });
});

describe('database backups', () => {
  it('creates a readable backup and keeps BACKUP_KEEP files', async () => {
    const harness = await loadModules();
    const first = await harness.methods.callMethod('system.backup', {}) as {
      file: string;
      name: string;
      bytes: number;
    };
    expect(existsSync(first.file)).toBe(true);
    expect(first.bytes).toBeGreaterThan(0);

    const check = new Database(first.file, { readonly: true });
    const tables = check.prepare(
      "select name from sqlite_master where type = 'table'",
    ).all() as Array<{ name: string }>;
    check.close();
    expect(tables.map((table) => table.name)).toEqual(expect.arrayContaining([
      'projects', 'tasks', 'executions', 'events', 'models',
    ]));

    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await harness.methods.callMethod('system.backup', {});
    expect(second).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await harness.methods.callMethod('system.backup', {});

    const listed = harness.methods.callMethod('system.backups', {}) as BackupInfo[];
    expect(listed).toHaveLength(1);
    expect(readdirSync(process.env.BACKUP_DIR!)).toHaveLength(1);
  });
});
