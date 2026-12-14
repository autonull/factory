import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { lt } from 'drizzle-orm';
import { db, sqlite } from '../db/client';
import * as t from '../db/schema';
import { env, paths } from '../config';

export function pruneEvents(now = new Date()): { expired: number; capped: number } {
  const cutoff = new Date(now.getTime() - env.EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  if (Number.isNaN(cutoff.getTime())) return { expired: 0, capped: 0 };
  const expired = db.delete(t.events)
    .where(lt(t.events.ts, cutoff))
    .run().changes;

  const capped = sqlite.prepare(`
    delete from events
    where project_id is not null
      and id in (
        select id from (
          select id, row_number() over (partition by project_id order by id desc) as rn
          from events
          where project_id is not null
        )
        where rn > ?
      )
  `).run(env.MAX_EVENTS_PER_PROJECT).changes;

  return { expired, capped };
}

interface LogFileInfo {
  name: string;
  path: string;
  size: number;
  mtimeMs: number;
  projectId: string;
  active: boolean;
}

export function pruneLogs(now = new Date(), dir = paths.logs): { deleted: number; bytes: number } {
  let names: string[];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.log'));
  } catch {
    return { deleted: 0, bytes: 0 };
  }

  const runs = db.select({
    outputRef: t.executions.outputRef,
    projectId: t.executions.projectId,
    status: t.executions.status,
  }).from(t.executions).all();
  const byRef = new Map<string, { projectId: string; active: boolean }>();
  for (const run of runs) {
    if (!run.outputRef) continue;
    byRef.set(resolve(run.outputRef), {
      projectId: run.projectId,
      active: run.status === 'starting' || run.status === 'running',
    });
  }

  const cutoff = now.getTime() - env.LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const remaining: LogFileInfo[] = [];
  let deleted = 0;
  let bytes = 0;
  const remove = (file: LogFileInfo) => {
    try {
      unlinkSync(file.path);
      deleted += 1;
      bytes += file.size;
    } catch {
      // A concurrent writer or another prune already removed it.
    }
  };

  for (const name of names) {
    const path = join(dir, name);
    let size: number;
    let mtimeMs: number;
    try {
      const stat = statSync(path);
      size = stat.size;
      mtimeMs = stat.mtimeMs;
    } catch {
      continue;
    }
    const meta = byRef.get(resolve(path));
    const file: LogFileInfo = {
      name,
      path,
      size,
      mtimeMs,
      projectId: meta?.projectId ?? 'unknown',
      active: meta?.active ?? false,
    };
    if (file.active) {
      remaining.push(file);
      continue;
    }
    if (file.mtimeMs < cutoff) {
      remove(file);
      continue;
    }
    remaining.push(file);
  }

  const cap = env.MAX_LOG_MB_PER_PROJECT * 1024 * 1024;
  const groups = new Map<string, LogFileInfo[]>();
  for (const file of remaining) {
    const group = groups.get(file.projectId) ?? [];
    group.push(file);
    groups.set(file.projectId, group);
  }
  for (const group of groups.values()) {
    group.sort((left, right) => left.mtimeMs - right.mtimeMs);
    let total = group.reduce((sum, file) => sum + file.size, 0);
    for (const file of group) {
      if (total <= cap) break;
      // Never unlink a log a running execution is writing to.
      if (file.active) continue;
      remove(file);
      total -= file.size;
    }
  }

  return { deleted, bytes };
}

let timer: NodeJS.Timeout | undefined;

export function startRetention() {
  try {
    pruneEvents();
    pruneLogs();
  } catch (error) {
    console.error({ err: error }, 'startup retention prune failed');
  }
  if (timer) return;
  timer = setInterval(() => {
    // Timer callbacks must never throw out: a full disk during the daily
    // prune is exactly when the unattended server must stay alive.
    try {
      pruneEvents();
      pruneLogs();
    } catch (error) {
      console.error({ err: error }, 'retention prune failed');
    }
  }, 24 * 60 * 60 * 1000);
  timer.unref();
}

export function stopRetention() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
