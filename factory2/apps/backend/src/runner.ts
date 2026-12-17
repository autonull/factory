import {
  createRunner, getRunWithOutput as readRun, listRunsForTask as listRuns,
  type RunnerDependencies,
} from '../../../packages/core/src/runner.js';
import { config } from './config.js';
import { db } from './db.js';

export const runnerDeps: RunnerDependencies = { db, config };

const runner = createRunner(runnerDeps);

export const { enqueue, healOnStartup, shutdown, stopActive } = runner;
export const getRunWithOutput = (runId: string) => readRun(runnerDeps, runId);
export const listRunsForTask = (taskId: string) => listRuns(runnerDeps, taskId);
