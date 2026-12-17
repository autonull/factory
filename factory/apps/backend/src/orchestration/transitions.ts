import { and, eq } from 'drizzle-orm';
import type { ProjectState } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { eventLog } from '../events/log';
import { log } from '../system/logger';

export const ALLOWED: Record<ProjectState, ProjectState[]> = {
  idle: ['selecting', 'finished', 'paused'],
  selecting: ['preparing', 'finished', 'paused', 'blocked'],
  preparing: ['executing', 'blocked', 'error', 'paused'],
  executing: ['checking', 'preparing', 'blocked', 'error', 'paused'],
  checking: ['preparing', 'reviewing', 'verifying', 'committing', 'advancing', 'blocked', 'error', 'paused'],
  reviewing: ['verifying', 'preparing', 'committing', 'advancing', 'blocked', 'error', 'paused'],
  verifying: ['committing', 'advancing', 'preparing', 'blocked', 'error', 'paused'],
  committing: ['advancing', 'blocked', 'error', 'paused'],
  advancing: ['selecting', 'finished', 'paused'],
  blocked: ['idle', 'selecting', 'paused'],
  paused: ['idle', 'selecting'],
  finished: ['idle'],
  error: ['idle', 'blocked', 'paused'],
};

export function transition(projectId: string, from: ProjectState, to: ProjectState): boolean {
  if (!ALLOWED[from]?.includes(to)) {
    throw new Error(`invalid transition ${from} -> ${to}`);
  }
  const updated = db.update(t.projects)
    .set({ state: to, stateEnteredAt: new Date(), updatedAt: new Date() })
    .where(and(eq(t.projects.id, projectId), eq(t.projects.state, from)))
    .returning({ id: t.projects.id })
    .all();
  if (updated.length === 0) return false;
  eventLog.append({
    projectId,
    type: 'project.state.changed',
    payload: { from, to },
  });
  log.info('project state changed', { projectId, from, to });
  return true;
}
