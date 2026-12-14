import { existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { BackupInfo } from '@factory/shared';
import { env, paths } from '../config';
import { sqlite } from '../db/client';
import { eventLog } from '../events/log';

function backupFile(name: string) {
  return join(paths.backups, name);
}

export function listBackups(): BackupInfo[] {
  return readdirSync(paths.backups)
    .filter((name) => name.endsWith('.db'))
    .map((name) => {
      const file = backupFile(name);
      const stat = statSync(file);
      return {
        name,
        path: file,
        bytes: stat.size,
        createdAt: stat.mtimeMs,
      };
    })
    .sort((left, right) => right.createdAt - left.createdAt);
}

let timer: NodeJS.Timeout | undefined;

export function startBackups() {
  if (timer || env.BACKUP_INTERVAL_HOURS <= 0) return;
  timer = setInterval(() => {
    void createBackup().catch((error) => {
      try {
        eventLog.append({
          type: 'system.backup.failed',
          level: 'error',
          payload: { error: error instanceof Error ? error.message : String(error) },
        });
      } catch (appendError) {
        console.error({ err: appendError }, 'backup failed and its event could not be recorded');
      }
    });
  }, env.BACKUP_INTERVAL_HOURS * 60 * 60 * 1000);
  timer.unref();
}

export function stopBackups() {
  if (timer) clearInterval(timer);
  timer = undefined;
}

export async function createBackup(now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const name = `factory-${stamp}.db`;
  const file = backupFile(name);
  await sqlite.backup(file);

  const backups = listBackups();
  const pruned = backups.slice(env.BACKUP_KEEP).map((backup) => {
    unlinkSync(backup.path);
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(`${backup.path}${suffix}`)) unlinkSync(`${backup.path}${suffix}`);
    }
    return backup.name;
  });
  const bytes = statSync(file).size;

  eventLog.append({
    type: 'system.backup',
    payload: { name, bytes, pruned },
  });
  return { file, name, bytes, pruned };
}
