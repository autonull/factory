import { z } from 'zod';

export const DEFAULT_MODEL = 'openscale/deepseek/deepseek-v4.1-flash';

export const FactoryConfigSchema = z.object({
  port: z.number().int().positive().default(8092),
  host: z.string().min(1).default('0.0.0.0'),
  model: z.string().min(1).default(DEFAULT_MODEL),
  fallbackModels: z.array(z.string().min(1)).default([]),
  cooldownMs: z.number().int().positive().default(120_000),
  opencodeBin: z.string().min(1).default('opencode'),
  timeoutMs: z.number().int().positive().default(3_600_000),
  autoContinue: z.boolean().default(true),
  contextThresholdPercent: z.number().positive().max(100).default(30),
  contextWindowTokens: z.number().int().positive().default(1_000_000),
  continuePrompt: z.string().min(1).default('continue'),
  continueMode: z.enum(['plain', 'delta']).default('plain'),
  continueGapMs: z.number().int().min(0).default(1_000),
  maxIterations: z.number().int().min(0).default(0),
  firstOutputTimeoutMs: z.number().int().positive().default(120_000),
  stallTimeoutMs: z.number().int().positive().default(300_000),
  stopGraceMs: z.number().int().positive().default(3_000),
  maxOutput: z.number().int().positive().default(512_000),
  eventRetention: z.number().int().positive().default(2000),
  runRetentionDays: z.number().int().min(0).default(30),
  runListLimit: z.number().int().positive().default(100),
  maxRunTimeMs: z.number().int().positive().default(5 * 60 * 1000),
});

export type FactoryConfig = z.infer<typeof FactoryConfigSchema>;

export interface SnapshotLimits {
  totalMs: number;
  firstOutputMs: number;
  stallMs: number;
  autoContinue: boolean;
  contextThresholdPercent: number;
  contextWindowTokens: number;
  continuePrompt: string;
  maxIterations: number;
  runListLimit: number;
  maxRunTimeMs: number;
}

export const limitsOf = (config: FactoryConfig): SnapshotLimits => ({
  totalMs: config.timeoutMs,
  firstOutputMs: config.firstOutputTimeoutMs,
  stallMs: config.stallTimeoutMs,
  autoContinue: config.autoContinue,
  contextThresholdPercent: config.contextThresholdPercent,
  contextWindowTokens: config.contextWindowTokens,
  continuePrompt: config.continuePrompt,
  maxIterations: config.maxIterations,
  runListLimit: config.runListLimit,
  maxRunTimeMs: config.maxRunTimeMs,
});

const defaultConfig: FactoryConfig = FactoryConfigSchema.parse({
  port: Number(process.env.PORT ?? 8092),
  host: process.env.FACTORY_HOST ?? '0.0.0.0',
  model: process.env.FACTORY_MODEL || DEFAULT_MODEL,
  fallbackModels: (process.env.FACTORY_FALLBACK_MODELS ?? '').split(',').map((m) => m.trim()).filter(Boolean),
  cooldownMs: Number(process.env.FACTORY_COOLDOWN_MS ?? 120_000),
  opencodeBin: process.env.OPENCODE_BIN ?? 'opencode',
  // Default 1 hour (3_600_000 ms). Override with FACTORY_TIMEOUT_MS (milliseconds).
  timeoutMs: Number(process.env.FACTORY_TIMEOUT_MS ?? 3_600_000),
  autoContinue: !['0', 'false', 'off'].includes((process.env.FACTORY_AUTO_CONTINUE ?? '1').toLowerCase()),
  contextThresholdPercent: Number(process.env.FACTORY_CONTEXT_THRESHOLD ?? 30),
  contextWindowTokens: Number(process.env.FACTORY_CONTEXT_WINDOW_TOKENS ?? 1_000_000),
  continuePrompt: process.env.FACTORY_CONTINUE_PROMPT ?? 'continue',
  continueMode: process.env.FACTORY_CONTINUE_MODE === 'delta' ? 'delta' : 'plain',
  continueGapMs: Number(process.env.FACTORY_CONTINUE_GAP_MS ?? 1_000),
  maxIterations: Number(process.env.FACTORY_MAX_ITERATIONS ?? 0),
  firstOutputTimeoutMs: Number(process.env.FACTORY_FIRST_OUTPUT_TIMEOUT_MS ?? 120_000),
  stallTimeoutMs: Number(process.env.FACTORY_STALL_TIMEOUT_MS ?? 300_000),
  stopGraceMs: Number(process.env.FACTORY_STOP_GRACE_MS ?? 3_000),
  maxOutput: Number(process.env.FACTORY_MAX_OUTPUT ?? 512_000),
  eventRetention: Number(process.env.FACTORY_EVENT_RETENTION ?? 2000),
  runRetentionDays: Number(process.env.FACTORY_RUN_RETENTION_DAYS ?? 30),
  runListLimit: Number(process.env.FACTORY_RUN_LIST_LIMIT ?? 100),
  maxRunTimeMs: Number(process.env.FACTORY_MAX_RUN_TIME_MS ?? 5 * 60 * 1000),
});

export function loadConfig(overrides: Partial<FactoryConfig> = {}): FactoryConfig {
  return FactoryConfigSchema.parse({ ...defaultConfig, ...overrides });
}