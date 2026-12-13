import { notInArray } from 'drizzle-orm';
import { db } from '../db/client';
import * as t from '../db/schema';
import { loadProject } from '../db/queries';
import { registerKick } from '../runtime';
import { systemState } from '../system/state';
import {
  onAdvancing, onChecking, onCommitting, onExecuting, onIdle,
  onPreparing, onReviewing, onSelecting, onVerifying,
} from './handlers';

type Handler = (project: NonNullable<ReturnType<typeof loadProject>>) => Promise<unknown>;

const handlers: Record<string, Handler> = {
  idle: onIdle,
  selecting: onSelecting,
  preparing: onPreparing,
  executing: onExecuting,
  checking: onChecking,
  reviewing: onReviewing,
  verifying: onVerifying,
  committing: onCommitting,
  advancing: onAdvancing,
};

class Reconciler {
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private running = false;
  private kicked = false;
  private locks = new Map<string, Promise<void>>();

  start() {
    this.stopped = false;
    registerKick(() => this.kick());
    this.schedule(0);
  }

  kick() {
    if (this.stopped) return;
    this.kicked = true;
    if (!this.running) this.schedule(0);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.tick().finally(() => {
        this.running = false;
        if (this.stopped) return;
        const delayMs = this.kicked ? 100 : 5_000;
        this.kicked = false;
        this.schedule(delayMs);
      });
    }, delay);
  }

  private async tick() {
    if (this.running || this.stopped || systemState.isPaused()) return;
    this.running = true;
    const projects = db.select({ id: t.projects.id }).from(t.projects)
      .where(notInArray(t.projects.state, ['paused', 'blocked', 'error', 'finished']))
      .all();
    for (const { id } of projects) {
      await this.withLock(id, async () => {
        try {
          const project = loadProject(id);
          if (!project) return;
          const handler = handlers[project.state];
          if (handler) await handler(project);
        } catch (error) {
          console.error({ projectId: id, error }, 'reconciler step failed');
        }
      });
    }
  }

  private withLock(projectId: string, fn: () => Promise<void>): Promise<void> {
    const previous = this.locks.get(projectId) ?? Promise.resolve();
    const next = previous.then(fn).finally(() => {
      if (this.locks.get(projectId) === next) this.locks.delete(projectId);
    });
    this.locks.set(projectId, next);
    return next;
  }
}

export const reconciler = new Reconciler();
