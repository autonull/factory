import type { Database } from 'better-sqlite3';
import type { FactoryConfig } from './config.js';
import type { EventLogger } from './task-events.js';
import type { EventFields, ProjectRow } from './store.js';
import type { AdapterChild } from './adapter.js';
import { createLogger } from './logger.js';
import { createOutputBuffer } from './output-buffer.js';
import { createModelRegistry } from './model-registry.js';
import { createContextWindowResolver } from './context-window.js';
import { createContinuationScheduler } from './continuation.js';
import { runOpencode } from './adapter.js';
import { emit } from './events.js';
import { otherQueuedCount, shouldYieldTask, type QueuedTask } from './scheduler.js';
import { autoResumeAfterTimeout } from './recovery.js';
import { maybeContinue } from './continuation.js';

/** Shared execution context passed between the runner, its task pipeline, and
 * the run-attempts / conclude-run modules. Kept in its own module so none of
 * those modules import from each other (no cycles). */
export interface RunnerContext {
  db: Database;
  config: FactoryConfig;
  events: EventLogger;
  log: ReturnType<typeof createLogger>;
  outputBuffer: ReturnType<typeof createOutputBuffer>;
  modelRegistry: ReturnType<typeof createModelRegistry>;
  contextWindowResolver: ReturnType<typeof createContextWindowResolver>;
  continuationScheduler: ReturnType<typeof createContinuationScheduler>;
  logEvent: (type: string, fields?: EventFields) => void;
  enqueue: (task: QueuedTask) => void;
  runningChild: AdapterChild | null;
  runningTaskId: string | null;
  runningRunId: string | null;
  stoppingRunId: string | null;
  shuttingDown: boolean;
  wakeWait: (() => void) | null;
  requireProject: (db: Database, id: string) => ProjectRow;
  runOpencode: typeof runOpencode;
  emit: typeof emit;
  otherQueuedCount: typeof otherQueuedCount;
  shouldYieldTask: typeof shouldYieldTask;
  appendOutput: (runId: string, text: string) => void;
  sleep: (ms: number) => Promise<void>;
  autoResumeAfterTimeout: typeof autoResumeAfterTimeout;
  maybeContinue: typeof maybeContinue;
}
