import { EventEmitter } from 'eventemitter3';

export interface FactoryEvents {
  snapshot: {
    projects: unknown[];
    tasks: unknown[];
    runs: unknown[];
    model: string;
    limits?: {
      totalMs: number; firstOutputMs: number; stallMs: number;
      autoContinue: boolean; contextThresholdPercent: number; contextWindowTokens: number;
      continuePrompt: string; maxIterations: number;
    };
  };
  event: { id: number; project_id: string | null; task_id: string | null; run_id: string | null; type: string; level: string; payload: unknown; ts: number };
  output: { runId: string; text: string };
  'task:queued': { taskId: string; projectId: string; kind: string };
  'task:started': { taskId: string; runId: string };
  'task:done': { taskId: string; runId: string; sessionId: string | null; durationMs: number };
  'task:failed': { taskId: string; runId: string; error: string | null; durationMs: number };
  'run:started': { runId: string; taskId: string; projectId: string };
  'run:done': { runId: string; taskId: string; sessionId: string | null; durationMs: number };
  'run:failed': { runId: string; taskId: string; error: string | null; durationMs: number };
  'run:stopped': { runId: string; taskId: string; durationMs: number };
}

export const eventBus = new EventEmitter<FactoryEvents>();

export function on<K extends keyof FactoryEvents>(event: K, listener: (data: FactoryEvents[K]) => void) {
  eventBus.on(event, listener);
}

export function off<K extends keyof FactoryEvents>(event: K, listener: (data: FactoryEvents[K]) => void) {
  eventBus.off(event, listener);
}

export function emit<K extends keyof FactoryEvents>(event: K, data: FactoryEvents[K]) {
  eventBus.emit(event, data);
}