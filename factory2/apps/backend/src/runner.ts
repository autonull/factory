import {
  createRunner, getRunWithOutput as readRun, listRunsForTask as listRuns,
  type RunnerDependencies,
} from '../../../packages/core/src/runner.js';
import { createEventLogger } from '../../../packages/core/src/task-events.js';
import { config } from './config.js';
import { db } from './db.js';

const events = createEventLogger({ db, config });

export const runnerDeps: RunnerDependencies = { db, config, events };

const runner = createRunner(runnerDeps);

export const {
  enqueue, refreshQueue, healOnStartup, runRetention, shutdown, stopActive, stopActiveForProject, stopTask,
  pauseQueue, resumeQueue, queueState, cancelQueued,
} = runner;
export const getRunWithOutput = (runId: string) => {
  const run = readRun(runnerDeps, runId);
  return run?.status === 'running' ? { ...run, output: runner.getOutput(runId) } : run;
};
export const listRunsForTask = (taskId: string) => listRuns(runnerDeps, taskId);
