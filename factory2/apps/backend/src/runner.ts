import { createRunner, getPromptForTask, addTask as coreAddTask, retryTask as coreRetryTask, setDispatch as coreSetDispatch, removeTask as coreRemoveTask, getPromptPreview as coreGetPromptPreview, listRunsForTask as coreListRunsForTask, getRunWithOutput as coreGetRunWithOutput, type RunnerDependencies } from '../../../packages/core/src/runner.js';
import { config } from './config.js';
import { db } from './db.js';
import { PROMPT_PRESETS } from './presets.js';
import { emit, on } from '../../../packages/core/src/events.js';

console.log('[runner.ts] config:', { eventRetention: config.eventRetention, maxOutput: config.maxOutput, model: config.model });

const runnerDeps: RunnerDependencies = {
  db,
  config,
  presets: PROMPT_PRESETS,
  getPromptForTask,
};

const runner = createRunner(runnerDeps);

// Forward events to WebSocket clients
on('snapshot', (data) => emit({ type: 'snapshot', snapshot: data }));
on('event', (data) => emit({ type: 'event', event: data }));
on('output', (data) => emit({ type: 'output', runId: data.runId, text: data.text }));

export const enqueue = runner.enqueue;
export const healOnStartup = runner.healOnStartup;
export const shutdown = runner.shutdown;
export const runOutput = runner.getOutput;
export const queue = runner.queue;

export function promptFor(task: { kind: 'plan' | 'prompt'; path: string | null; prompt: string | null }): string {
  if (task.kind === 'prompt') return task.prompt ?? '';
  return [
    `Complete the plan file ${task.path} in this repository.`,
    'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
    "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
    'Update the plan file as you go; mark it complete when nothing remains.',
  ].join(' ');
}

export function addTask(projectId: string, fields: { kind: 'plan' | 'prompt'; path?: string | null; prompt?: string | null; dispatch: 'continue' | 'fresh' | 'fork' }) {
  return coreAddTask(runnerDeps, projectId, fields);
}

export function retryTask(taskId: string) {
  return coreRetryTask(runnerDeps, taskId);
}

export function setDispatch(taskId: string, dispatch: 'continue' | 'fresh' | 'fork') {
  return coreSetDispatch(runnerDeps, taskId, dispatch);
}

export function removeTask(taskId: string) {
  return coreRemoveTask(runnerDeps, taskId);
}

export function getPromptPreview(taskId: string) {
  return coreGetPromptPreview(runnerDeps, taskId);
}

export function listRunsForTask(taskId: string) {
  return coreListRunsForTask(runnerDeps, taskId);
}

export function getRunWithOutput(runId: string) {
  return coreGetRunWithOutput(runnerDeps, runId);
}