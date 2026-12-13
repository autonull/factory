import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { kick } from '../runtime';

export function resolveIntervention(
  id: string,
  status: 'resolved' | 'dismissed',
  resolution?: string,
) {
  const intervention = db.select().from(t.interventions).where(eq(t.interventions.id, id)).get();
  if (!intervention) throw new AppError(404, 'intervention not found', 'not_found');

  db.update(t.interventions).set({
    status,
    resolution: resolution ?? null,
    resolvedAt: new Date(),
  }).where(eq(t.interventions.id, intervention.id)).run();

  const remaining = db.select({ id: t.interventions.id }).from(t.interventions)
    .where(and(
      eq(t.interventions.projectId, intervention.projectId),
      eq(t.interventions.status, 'open'),
    ))
    .get();
  if (!remaining) {
    const project = db.select().from(t.projects)
      .where(eq(t.projects.id, intervention.projectId))
      .get();
    if (project?.state === 'blocked') {
      db.update(t.projects).set({
        state: 'idle',
        currentTaskId: null,
        currentExecutionId: null,
        lastError: null,
        updatedAt: new Date(),
      }).where(eq(t.projects.id, project.id)).run();
      kick();
    }
  }
  return db.select().from(t.interventions).where(eq(t.interventions.id, intervention.id)).get();
}
