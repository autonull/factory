import type { ProjectConfig } from './types';

export const DEFAULT_PROJECT_CONFIG: ProjectConfig = {
  todoDir: '.',
  queueOrder: 'alphabetical',
  reviewPolicy: 'disabled',
  maxContinuations: 6,
  maxReviews: 2,
  maxExecutionFailures: 3,
  verificationPolicy: 'none',
  verificationRequiredSuites: [],
  gitPolicy: 'opencode_managed',
  requireCleanWorktree: true,
  allowDefaultBranch: false,
  streamingEnabled: true,
  executionTimeoutMs: 1_800_000,
  verificationTimeoutMs: 600_000,
  modelPreferences: [],
  env: {},
};

export function mergeProjectConfig(patch?: Partial<ProjectConfig> | null): ProjectConfig {
  return { ...DEFAULT_PROJECT_CONFIG, ...(patch ?? {}) };
}
