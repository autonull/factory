import { spawn } from 'node:child_process';
import {
  existsSync, mkdtempSync, readdirSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { BackupInfo, EventRecord, Model, Provider } from '@factory/shared';
import { createRepo, loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();
process.env.BACKUP_DIR = mkdtempSync(join(tmpdir(), 'factory-backups-'));
process.env.BACKUP_KEEP = '1';
process.env.MAX_LOG_MB_PER_PROJECT = '1';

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

    const older = harness.methods.callMethod('event.list', {
      limit: 10,
      before: all[0]!.id,
    }) as EventRecord[];
    expect(older.map((event) => event.type)).toEqual(['task.started']);

    const newer = harness.methods.callMethod('event.list', {
      limit: 10,
      after: all[1]!.id,
    }) as EventRecord[];
    expect(newer.map((event) => event.type)).toEqual(['execution.failed']);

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

describe('provider management', () => {
  it('adds, updates, blocks removal with models, then deletes', async () => {
    const harness = await loadModules();
    const provider = harness.methods.callMethod('provider.add', {
      name: 'test-provider',
      connection: 'test',
      type: 'api',
      maxConcurrency: 2,
    }) as Provider;
    expect(provider.name).toBe('test-provider');
    expect(provider.maxConcurrency).toBe(2);

    const updated = harness.methods.callMethod('provider.update', {
      id: provider.id,
      maxConcurrency: 3,
    }) as Provider;
    expect(updated.maxConcurrency).toBe(3);

    expect(() => harness.methods.callMethod('provider.add', {
      name: 'test-provider',
      connection: 'test',
    })).toThrow();

    const model = harness.methods.callMethod('model.add', {
      providerId: provider.id,
      identifier: 'test/model',
    }) as Model;
    expect(() => harness.methods.callMethod('provider.delete', {
      id: provider.id,
    })).toThrow();

    harness.methods.callMethod('model.delete', { id: model.id });
    expect(harness.methods.callMethod('provider.delete', { id: provider.id })).toBe(true);
  });
});

describe('log retention', () => {
  it('removes expired files and caps each project group by size', async () => {
    await loadModules();
    const { pruneLogs } = await import('../apps/backend/src/system/retention');
    const dir = mkdtempSync(join(tmpdir(), 'factory-logs-'));
    const old = join(dir, 'old.log');
    writeFileSync(old, 'old');
    const oldDate = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
    utimesSync(old, oldDate, oldDate);

    const older = join(dir, 'older.log');
    writeFileSync(older, 'x'.repeat(800 * 1024));
    const olderDate = new Date(Date.now() - 10 * 60 * 1000);
    utimesSync(older, olderDate, olderDate);

    const newer = join(dir, 'newer.log');
    writeFileSync(newer, 'y'.repeat(800 * 1024));

    const result = pruneLogs(new Date(), dir);
    expect(result.deleted).toBe(2);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(older)).toBe(false);
    expect(existsSync(newer)).toBe(true);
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

describe('instance lock and model lifecycle', () => {
  it('refuses a second lock holder for the same database and frees on release', async () => {
    const { acquireInstanceLock } = await import('../apps/backend/src/system/instance-lock');
    const dbPath = join(mkdtempSync(join(tmpdir(), 'factory-lock-')), 'factory.db');
    const lock = acquireInstanceLock(dbPath);
    expect(() => acquireInstanceLock(dbPath)).toThrow(/already running/);
    lock.release();
    expect(() => acquireInstanceLock(dbPath).release()).not.toThrow();
  });

  it('takes over a lock whose pid was recycled by an unrelated process', async () => {
    const { acquireInstanceLock } = await import('../apps/backend/src/system/instance-lock');
    const dbPath = join(mkdtempSync(join(tmpdir(), 'factory-lock-')), 'factory.db');
    const sleeper = spawn('sleep', ['60'], { detached: true });
    sleeper.unref();
    try {
      // A live but unrelated pid in the lock (recycled after a crash):
      // takeover must proceed instead of refusing forever.
      writeFileSync(`${dbPath}.lock`, `${sleeper.pid}\n2026-01-01T00:00:00.000Z\n`);
      const lock = acquireInstanceLock(dbPath);
      lock.release();
    } finally {
      try { process.kill(-sleeper.pid!, 'SIGKILL'); } catch { /* already gone */ }
    }
  });

  it('blocks removing a model with execution history instead of a raw FK error', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const { eq } = await import('drizzle-orm');
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
    });
    const model = db.select().from(t.models).get()!;
    db.insert(t.executions).values({
      id: 'exec-model-history',
      projectId: project.id,
      taskId: null,
      modelId: model.id,
      providerId: model.providerId,
      template: 'continue',
      status: 'completed',
    }).run();
    expect(() => harness.methods.callMethod('model.delete', { id: model.id }))
      .toThrow(/execution history/);
    expect(db.select().from(t.models).where(eq(t.models.id, model.id)).get()).toBeTruthy();
  });

  it('does not resurrect a deleted model on the next seed', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const { eq } = await import('drizzle-orm');
    const provider = harness.methods.callMethod('provider.add', {
      name: 'seed-test-provider',
      connection: 'test',
      type: 'api',
    }) as Provider;
    const model = harness.methods.callMethod('model.add', {
      providerId: provider.id,
      identifier: 'seed-test/model',
    }) as Model;
    harness.methods.callMethod('model.delete', { id: model.id });
    const { seedModels } = await import('../apps/backend/src/models/seed');
    seedModels();
    expect(db.select().from(t.models).where(eq(t.models.id, model.id)).get()).toBeUndefined();
  });
});
