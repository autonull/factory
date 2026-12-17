import { existsSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { displayNameOf, providerNameOf } from './models/classify';

export const factoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const envFile = resolve(factoryRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const boolEnv = (defaultValue: boolean) => z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .default(defaultValue ? 'true' : 'false')
  .transform((value) => value === 'true' || value === '1' || value === 'yes');

const envSchema = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8091),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  // Unset: Fastify logs go to stdout (the run.sh terminal) only.
  FACTORY_LOG_FILE: z.string().default(''),
  DB_PATH: z.string().default('./data/factory.db'),
  /** SQLite WAL auto-checkpoint pages (0 disables): bounds WAL growth. */
  WAL_AUTOCHECKPOINT: z.coerce.number().int().nonnegative().max(100_000).default(1000),
  BACKUP_DIR: z.string().default('./data/backups'),
  BACKUP_KEEP: z.coerce.number().int().positive().max(1_000).default(7),
  // Capped well under the ~596h at which setInterval overflows to ~1ms
  // (a backup storm would fill the disk it is trying to protect).
  BACKUP_INTERVAL_HOURS: z.coerce.number().int().nonnegative().max(720).default(24),
  OPENCODE_BIN: z.string().default('opencode'),
  PROMPT_MODE: z.enum(['argv', 'stdin']).default('argv'),
  FACTORY_MODELS: z.string().default('nvidia/nvidia/nemotron-3-ultra-550b-a55b'),
  FACTORY_MODEL_CONCURRENCY: z.coerce.number().int().positive().default(1),
  // Global (not per-lane) by design (`.8` §2.7): Continue a session
  // under a different model, re-basing the gauge. Off ⇒ model change
  // dispatches Fork instead.
  FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION: boolEnv(true),
  /** Override path for the models.dev catalog cache (gauge limits). */
  FACTORY_MODELS_DEV_CACHE: z.string().default(''),
  EVENT_RETENTION_DAYS: z.coerce.number().int().positive().max(3_650).default(14),
  MAX_EVENTS_PER_PROJECT: z.coerce.number().int().positive().max(10_000_000).default(100_000),
  LOG_RETENTION_DAYS: z.coerce.number().int().positive().max(3_650).default(14),
  MAX_LOG_MB_PER_PROJECT: z.coerce.number().int().positive().default(2048),
  MAX_LOG_MB_PER_EXECUTION: z.coerce.number().int().positive().default(64),
  VERIFICATION_REUSE_DAYS: z.coerce.number().int().positive().default(30),
  FACTORY_TOKEN: z.string().default(''),
  FACTORY_CONTAINER: boolEnv(false),
  REQUIRE_ISOLATION: boolEnv(false),
  FACTORY_EGRESS_POLICY: z.enum(['open', 'allowlist', 'deny']).default('open'),
  FACTORY_EGRESS_ALLOWLIST: z.string().default(''),
  FACTORY_EGRESS_PROXY: z.string().default(''),
  DISABLE_PORTFOLIO_SYNC: boolEnv(false),
  START_PAUSED: boolEnv(false),
  MIN_DISK_MB: z.coerce.number().int().positive().default(2048),
  /** Minimum opencode version (semver). Warn if below; don't block. */
  OPENCODE_MIN_VERSION: z.string().default('1.0.0'),
  /** Disk growth projection: estimated MB per 24h (DB + logs + repo). Warn if projected > 50% free. */
  DISK_GROWTH_MB_PER_DAY: z.coerce.number().int().nonnegative().default(500),
  /** Egress probe timeout (ms). Test provider endpoint connectivity. */
  EGRESS_PROBE_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
});

let env: z.infer<typeof envSchema>;
try {
  env = envSchema.parse(process.env);
} catch (error) {
  const issues = error instanceof z.ZodError
    ? error.issues.map((issue) => `  ${issue.path.join('.') || '(env)'}: ${issue.message}`).join('\n')
    : String(error);
  throw new Error(`Invalid factory configuration in environment/.env:\n${issues}`);
}
export { env };

export const paths = {
  root: factoryRoot,
  db: isAbsolute(env.DB_PATH) ? env.DB_PATH : resolve(factoryRoot, env.DB_PATH),
  drizzle: resolve(factoryRoot, 'apps/backend/drizzle'),
  logs: resolve(factoryRoot, 'data/logs'),
  backups: isAbsolute(env.BACKUP_DIR) ? env.BACKUP_DIR : resolve(factoryRoot, env.BACKUP_DIR),
  logFile: env.FACTORY_LOG_FILE
    ? (isAbsolute(env.FACTORY_LOG_FILE) ? env.FACTORY_LOG_FILE : resolve(factoryRoot, env.FACTORY_LOG_FILE))
    : null,
  dashboardDist: resolve(factoryRoot, 'apps/dashboard/dist'),
};

mkdirSync(dirname(paths.db), { recursive: true });
mkdirSync(paths.logs, { recursive: true });
mkdirSync(paths.backups, { recursive: true });

export const modelSeeds = env.FACTORY_MODELS.split(',')
  .map((value) => value.trim())
  .filter(Boolean)
  .map((identifier) => ({
    providerName: providerNameOf(identifier),
    identifier,
    displayName: displayNameOf(identifier),
  }));
