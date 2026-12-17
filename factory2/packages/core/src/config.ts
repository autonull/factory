import { z } from 'zod';

export const FactoryConfigSchema = z.object({
  port: z.number().int().positive().default(8092),
  host: z.string().min(1).default('0.0.0.0'),
  model: z.string().min(1).default('openscale/deepseek/deepseek-v4.1-flash'),
  fallbackModels: z.array(z.string().min(1)).default([]),
  cooldownMs: z.number().int().positive().default(120_000),
  opencodeBin: z.string().min(1).default('opencode'),
  timeoutMs: z.number().int().positive().default(1_800_000),
  firstOutputTimeoutMs: z.number().int().positive().default(120_000),
  stallTimeoutMs: z.number().int().positive().default(300_000),
  stopGraceMs: z.number().int().positive().default(3_000),
  maxOutput: z.number().int().positive().default(512_000),
  eventRetention: z.number().int().positive().default(2000),
});

export type FactoryConfig = z.infer<typeof FactoryConfigSchema>;

export const defaultConfig: FactoryConfig = FactoryConfigSchema.parse({
  port: Number(process.env.PORT ?? 8092),
  host: process.env.FACTORY_HOST ?? '0.0.0.0',
  model: process.env.FACTORY_MODEL ?? 'openscale/deepseek/deepseek-v4.1-flash',
  fallbackModels: (process.env.FACTORY_FALLBACK_MODELS ?? '').split(',').map((m) => m.trim()).filter(Boolean),
  cooldownMs: Number(process.env.FACTORY_COOLDOWN_MS ?? 120_000),
  opencodeBin: process.env.OPENCODE_BIN ?? 'opencode',
  timeoutMs: Number(process.env.FACTORY_TIMEOUT_MS ?? 1_800_000),
  firstOutputTimeoutMs: Number(process.env.FACTORY_FIRST_OUTPUT_TIMEOUT_MS ?? 120_000),
  stallTimeoutMs: Number(process.env.FACTORY_STALL_TIMEOUT_MS ?? 300_000),
  stopGraceMs: Number(process.env.FACTORY_STOP_GRACE_MS ?? 3_000),
  maxOutput: 512_000,
  eventRetention: 2000,
});

export function loadConfig(overrides: Partial<FactoryConfig> = {}): FactoryConfig {
  return FactoryConfigSchema.parse({ ...defaultConfig, ...overrides });
}