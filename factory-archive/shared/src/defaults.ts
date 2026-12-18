import type { ExecTemplate } from './enums';
import type { ProjectConfig } from './types';

const DEFAULT_PROJECT_CONFIG: ProjectConfig = {
  todoDir: '.',
  reviewPolicy: 'disabled',
  maxTurnsPerRun: 6,
  maxTurnsPerItem: 3,
  maxReviews: 2,
  maxExecutionFailures: 3,
  verificationPolicy: 'none',
  verificationRequiredSuites: [],
  gitPolicy: 'opencode_managed',
  requireCleanWorktree: true,
  streamingEnabled: true,
  executionTimeoutMs: 1_800_000,
  verificationTimeoutMs: 600_000,
  modelPreferences: [],
  env: {},
  verificationPrompt: '',
};

export function mergeProjectConfig(patch?: Partial<ProjectConfig> | null): ProjectConfig {
  return { ...DEFAULT_PROJECT_CONFIG, ...(patch ?? {}) };
}

/** Config-level agent for a stage: per-stage override, else the
 * project default, else null (OpenCode's own default agent). */
export function resolveConfigAgent(config: ProjectConfig, template: ExecTemplate): string | null {
  return config.stageAgents?.[template]?.trim() || config.agent?.trim() || null;
}
