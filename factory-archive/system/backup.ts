import { existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { BackupInfo } from '@factory/shared';
import { env, paths } from '../config';
import { startTimer, type DailyTimer } from './timer';
import { sqlite } from '../db/client';
import { errorMessage } from '../errors';
import { eventLog } from '../events/log';
import { log } from './logger';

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

let timer: DailyTimer | undefined;

export function startBackups() {
  if (timer || env.BACKUP_INTERVAL_HOURS <= 0) return;
  timer = startTimer(env.BACKUP_INTERVAL_HOURS * 60 * 60 * 1000, () => createBackup(), (error) => {
    try {
      eventLog.append({
        type: 'system.backup.failed',
        level: 'error',
        payload: { error: errorMessage(error) },
      });
    } catch (appendError) {
      log.error('backup failed and its event could not be recorded', { err: appendError });
    }
  });
}

export function stopBackups() {
  timer?.stop();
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
