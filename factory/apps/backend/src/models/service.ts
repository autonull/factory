import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { ACTIVE_EXEC_STATUSES, AVAILABILITY, PROVIDER_HEALTH, PROVIDER_TYPES, type AgentInfo } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { env } from '../config';
import { AppError } from '../errors';
import { childEnv } from '../executions/adapter';
import { parse } from '../validation';
import { ensureProviderByName, loadModel, loadProvider, requireModel, requireProvider } from '../db/queries';
import { headBytes } from '../files';
import { displayNameOf, providerNameOf } from './classify';
import { killProcessGroup } from '../system/process';

const createModelSchema = z.object({
  providerId: z.string().min(1),
  identifier: z.string().min(1),
  displayName: z.string().min(1).optional(),
  priority: z.number().int().nonnegative().default(100),
  enabled: z.boolean().default(true),
});

const patchModelSchema = z.object({
  displayName: z.string().min(1).optional(),
  priority: z.number().int().nonnegative().optional(),
  enabled: z.boolean().optional(),
  availability: z.enum(AVAILABILITY).optional(),
});

const createProviderSchema = z.object({
  name: z.string().min(1),
  connection: z.string().min(1).default('default'),
  type: z.enum(PROVIDER_TYPES).default('api'),
  maxConcurrency: z.number().int().positive().default(1),
  health: z.enum(PROVIDER_HEALTH).optional(),
  meta: z.record(z.unknown()).optional(),
});

const patchProviderSchema = createProviderSchema.partial();

/** Provider row (id only) matching name, plus connection when given,
 * optionally excluding one id (update's against-itself dup check). */
function providerByNameConnection(name: string, connection?: string, excludeId?: string) {
  return db.select({ id: t.providers.id }).from(t.providers)
    .where(and(
      eq(t.providers.name, name),
      connection === undefined ? undefined : eq(t.providers.connection, connection),
      excludeId === undefined ? undefined : sql`${t.providers.id} <> ${excludeId}`,
    ))
    .get();
}

function assertKnownModelIds(ids: string[]) {
  const distinct = new Set(ids);
  if (distinct.size === 0) return;
  const row = db.select({ value: sql<number>`count(*)` }).from(t.models)
    .where(inArray(t.models.id, [...distinct]))
    .get();
  if (Number(row?.value ?? 0) !== distinct.size) {
    throw new AppError(400, 'model list contains an unknown id', 'unknown_model');
  }
}

// Bulk enable/disable for catalog curation (the dashboard sends every
// filtered row id; the imported catalog is 800+ rows).
const setEnabledManySchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(5000),
  enabled: z.boolean(),
});

export function listCatalog() {
  return {
    providers: db.select().from(t.providers).all(),
    models: db.select().from(t.models)
      .orderBy(t.models.priority)
      .all(),
  };
}

export function listProviders() {
  return db.select().from(t.providers).all();
}

export function addProvider(value: unknown) {
  const input = parse(createProviderSchema, value);
  const connection = input.connection ?? 'default';
  const existing = providerByNameConnection(input.name, connection);
  if (existing) throw new AppError(409, 'provider already exists', 'provider_exists');
  const id = ulid();
  db.insert(t.providers).values({
    id,
    name: input.name,
    connection,
    type: input.type ?? 'api',
    maxConcurrency: input.maxConcurrency ?? 1,
    health: input.health ?? 'unknown',
    meta: input.meta ?? {},
  }).run();
  return loadProvider(id);
}

export function updateProvider(id: string, value: unknown) {
  const input = parse(patchProviderSchema, value);
  const provider = requireProvider(id);
  if (input.name || input.connection) {
    const name = input.name ?? provider.name;
    const connection = input.connection ?? provider.connection;
    const duplicate = providerByNameConnection(name, connection, id);
    if (duplicate) throw new AppError(409, 'provider already exists', 'provider_exists');
  }
  db.update(t.providers).set({
    ...input,
    updatedAt: new Date(),
  }).where(eq(t.providers.id, id)).run();
  return loadProvider(id);
}

export function deleteProvider(id: string) {
  requireProvider(id);
  const model = db.select({ id: t.models.id }).from(t.models)
    .where(eq(t.models.providerId, id))
    .get();
  if (model) throw new AppError(409, 'provider has models', 'provider_has_models');
  const active = db.select({ id: t.executions.id }).from(t.executions)
    .where(and(
      eq(t.executions.providerId, id),
      inArray(t.executions.status, ACTIVE_EXEC_STATUSES),
    ))
    .get();
  if (active) throw new AppError(409, 'provider has an active execution', 'execution_active');
  db.delete(t.providers).where(eq(t.providers.id, id)).run();
  return true;
}

export function addModel(value: unknown) {
  const input = parse(createModelSchema, value);
  const provider = loadProvider(input.providerId);
  if (!provider) throw new AppError(400, 'provider not found', 'provider_missing');
  const duplicate = db.select({ id: t.models.id }).from(t.models)
    .where(and(eq(t.models.providerId, provider.id), eq(t.models.identifier, input.identifier)))
    .get();
  if (duplicate) {
    throw new AppError(409, 'model already exists for this provider', 'model_exists');
  }
  const id = ulid();
  db.insert(t.models).values({
    id,
    providerId: provider.id,
    identifier: input.identifier,
    displayName: input.displayName ?? displayNameOf(input.identifier),
    priority: input.priority,
    enabled: input.enabled,
  }).run();
  return loadModel(id);
}

export function updateModel(id: string, value: unknown) {
  const input = parse(patchModelSchema, value);
  requireModel(id);
  db.update(t.models).set({
    ...input,
    // A manual cooldown with no expiry would exclude the model forever
    // (the selector sweep only expires dated cooldowns): stamp one.
    ...(input.availability === 'cooldown'
      ? { cooldownUntil: new Date(Date.now() + 10 * 60_000) }
      : input.availability
        ? { cooldownUntil: null }
        : {}),
    updatedAt: new Date(),
  }).where(eq(t.models.id, id)).run();
  return loadModel(id);
}

export function setModelsEnabled(value: unknown) {
  const input = parse(setEnabledManySchema, value);
  const ids = [...new Set(input.ids)];
  assertKnownModelIds(ids);
  const result = db.update(t.models)
    .set({ enabled: input.enabled, updatedAt: new Date() })
    .where(and(inArray(t.models.id, ids), ne(t.models.enabled, input.enabled)))
    .run();
  return { updated: result.changes, total: ids.length };
}

export function deleteModel(id: string) {
  requireModel(id);
  const used = db.select({ id: t.executions.id }).from(t.executions)
    .where(eq(t.executions.modelId, id))
    .get();
  if (used) {
    throw new AppError(
      409,
      'model has execution history and cannot be removed — disable it instead',
      'model_in_use',
    );
  }
  db.delete(t.models).where(eq(t.models.id, id)).run();
}

export function reorderModels(ids: string[]) {
  assertKnownModelIds(ids);
  // The dashboard sends the full catalog on every Move click: skip
  // rows whose priority is already correct instead of rewriting
  // (and re-stamping) hundreds of unchanged rows per click.
  const current = new Map(db.select({ id: t.models.id, priority: t.models.priority })
    .from(t.models).where(inArray(t.models.id, ids)).all()
    .map((row) => [row.id, row.priority]));
  db.transaction((tx) => {
    ids.forEach((id, index) => {
      const priority = (index + 1) * 10;
      if (current.get(id) === priority) return;
      tx.update(t.models).set({
        priority,
        updatedAt: new Date(),
      }).where(eq(t.models.id, id)).run();
    });
  });
  return listCatalog();
}

/** Async spawn-capture of an opencode CLI probe (15s timeout, group
 * kill): a synchronous call would freeze every lane for the whole
 * discovery when the operator clicks Probe. */
function captureOpencode(args: string[], label: string, code: string, timeoutMs = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(env.OPENCODE_BIN, args, {
      env: childEnv(),
      detached: process.platform !== 'win32',
    });
    // Byte-accurate caps: count bytes as they land and take only the
    // head that fits (never split a code point, never overshoot by a
    // whole chunk). Decoders keep split multibyte sequences intact.
    let stdout = '';
    let stdoutBytes = 0;
    let stderr = '';
    let stderrBytes = 0;
    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(stdout);
    };
    const timer = setTimeout(() => {
      killProcessGroup(child, 'SIGKILL');
      finish(new AppError(502, `${label} timed out after ${timeoutMs / 1000}s`, code));
    }, timeoutMs);
    child.stdout?.on('data', (buffer: Buffer) => {
      const room = 4 * 1024 * 1024 - stdoutBytes;
      if (room <= 0) return;
      const piece = headBytes(stdoutDecoder.write(buffer), room);
      stdout += piece;
      stdoutBytes += Buffer.byteLength(piece);
    });
    child.stderr?.on('data', (buffer: Buffer) => {
      const room = 64 * 1024 - stderrBytes;
      if (room <= 0) return;
      const piece = headBytes(stderrDecoder.write(buffer), room);
      stderr += piece;
      stderrBytes += Buffer.byteLength(piece);
    });
    child.on('error', (error) => finish(new AppError(
      502, error.message || `${label} failed`, code,
    )));
    child.on('close', (exitCode) => {
      stdout += stdoutDecoder.end();
      stderr += stderrDecoder.end();
      if (exitCode !== 0) {
        finish(new AppError(502, stderr.trim() || `${label} exited ${exitCode}`, code));
      } else {
        finish();
      }
    });
  });
}

async function readModelIdentifiers(): Promise<string[]> {
  const stdout = await captureOpencode(['models'], 'model discovery', 'discovery_failed');
  return [...new Set(parseModelList(stdout))];
}

/** Available OpenCode agents (`opencode debug agents`, hidden internal
 * agents excluded) for the dashboard pickers. Probed once per process
 * and cached (the WS handler serializes per-client messages, so a slow
 * probe must never stall every later request on a lane mount); probe
 * failures resolve to [] and the pickers fall back to free text. */
let agentsCache: Promise<AgentInfo[]> | null = null;

export function listAgents(): Promise<AgentInfo[]> {
  agentsCache ??= (async () => {
    try {
      const stdout = await captureOpencode(['debug', 'agents'], 'agent discovery', 'agent_discovery_failed', 5_000);
      const parsed: unknown = JSON.parse(stdout);
      if (!Array.isArray(parsed)) { agentsCache = null; return []; }
      const agents: AgentInfo[] = [];
      for (const entry of parsed) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        if (typeof rec.id !== 'string' || !rec.id || rec.hidden === true) continue;
        agents.push({
          id: rec.id,
          name: typeof rec.name === 'string' && rec.name ? rec.name : rec.id,
          description: typeof rec.description === 'string' ? rec.description : '',
          mode: typeof rec.mode === 'string' ? rec.mode : '',
        });
      }
      return agents;
    } catch (error) {
      // Do not cache failures for the process lifetime: the next call re-probes.
      agentsCache = null;
      console.error({ err: error }, 'agent discovery failed — agent pickers fall back to free text');
      return [];
    }
  })();
  return agentsCache;
}

export function syncModels(identifiers: string[]) {
  let added = 0;
  for (const identifier of identifiers) {
    const provider = ensureProviderByName(providerNameOf(identifier));
    if (!provider) continue;
    const existing = db.select({ id: t.models.id }).from(t.models)
      .where(eq(t.models.identifier, identifier))
      .get();
    if (existing) continue;
    // Discovered models start disabled: importing the full OpenCode
    // catalog must not silently widen the selection queue — the
    // operator ticks Enabled on the Models page to queue a model.
    // Env-seeded presets (seedModels) stay enabled as before.
    db.insert(t.models).values({
      id: ulid(),
      providerId: provider.id,
      identifier,
      displayName: displayNameOf(identifier),
      priority: 100,
      availability: 'unknown',
      enabled: false,
    }).run();
    added += 1;
  }
  return { discovered: identifiers.length, added };
}

export async function discoverModels(): Promise<{ discovered: number; added: number }> {
  return syncModels(await readModelIdentifiers());
}

export async function probeProviders(): Promise<{
  discovered: number;
  added: number;
  healthy: number;
  updated: number;
}> {
  const identifiers = await readModelIdentifiers();
  const synced = syncModels(identifiers);
  const healthy = new Set(identifiers.map((identifier) => providerNameOf(identifier)));
  let updated = 0;
  for (const provider of db.select().from(t.providers).all()) {
    const health = healthy.has(provider.name) ? 'healthy' : 'unknown';
    if (health !== provider.health) {
      db.update(t.providers).set({ health, updatedAt: new Date() }).where(eq(t.providers.id, provider.id)).run();
      updated += 1;
    }
  }
  return { ...synced, healthy: healthy.size, updated };
}

export function parseModelList(output: string): string[] {
  return output.split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[\w.@~-]+\/[\w./@:~-]+$/.test(line));
}
