import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import pino from 'pino';
import { env, modelSeeds, paths } from './config';
import { db } from './db/client';
import * as t from './db/schema';
import { discoverModels } from './models/service';
import { authorized } from './auth';
import { runMigrations } from './db/migrate';
import { AppError } from './errors';
import { eventLog, setBroadcaster } from './events/log';
import { reconciler } from './orchestration/reconciler';
import { syncPortfolioProjects } from './projects/portfolio';
import { recover, shutdown } from './system/recovery';
import { startBackups } from './system/backup';
import { acquireInstanceLock } from './system/instance-lock';
import { runPreflight } from './system/preflight';
import { startRetention } from './system/retention';
import { systemState } from './system/state';
import { startHeartbeat, wsHub } from './ws/hub';
import { createWsHandler } from './ws/handler';

const LOG_FILE_MAX_BYTES = 50 * 1024 * 1024;

// Fastify/pino logs go to stdout by default (the run.sh terminal). With
// FACTORY_LOG_FILE set they append to that file instead, so diagnostics
// survive a closed terminal. One startup rotation caps growth across
// restarts: over the cap, the old file becomes "<file>.1" first.
function createLogger(): FastifyBaseLogger {
  const options = {
    level: env.LOG_LEVEL,
    redact: ['req.headers.authorization', 'req.headers.cookie', '*.token', '*.apiKey'],
    serializers: {
      // The WS upgrade URL carries ?token=… — never write the
      // credential into access logs on disk.
      req: (req: { method?: string; url?: string; host?: string }) => ({
        method: req.method,
        url: req.url?.replace(/([?&]token=)[^&\s]*/g, '$1REDACTED'),
        host: req.host,
      }),
    },
  };
  if (!paths.logFile) return pino(options);
  mkdirSync(dirname(paths.logFile), { recursive: true });
  if (existsSync(paths.logFile) && statSync(paths.logFile).size > LOG_FILE_MAX_BYTES) {
    renameSync(paths.logFile, `${paths.logFile}.1`);
  }
  return pino(options, pino.destination({ dest: paths.logFile, append: true, mkdir: true }));
}

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({ loggerInstance: createLogger(), bodyLimit: 1_000_000 });

  await app.register(websocket, { options: { maxPayload: 1_000_000 } });
  const guard = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!authorized(request.raw.url, request.headers, env.FACTORY_TOKEN)) {
      await reply.code(401).send({ error: 'unauthorized' });
    }
  };
  app.get('/ws', { websocket: true, preValidation: guard }, createWsHandler());

  const dashboard = resolve(paths.dashboardDist, 'index.html');
  if (existsSync(dashboard)) {
    await app.register(fastifyStatic, { root: paths.dashboardDist });
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api') || request.raw.url?.startsWith('/ws')) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return reply.sendFile('index.html');
    });
  } else {
    const help = 'Dashboard not built. Run `pnpm factory` (builds it), or '
      + '`pnpm dashboard:build` and restart. The /ws control plane is up.';
    app.get('/', async (_request, reply) => reply.code(503).type('text/plain').send(help));
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api') || request.raw.url?.startsWith('/ws')) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return reply.code(503).type('text/plain').send(help);
    });
  }

  app.setErrorHandler((error, request, reply) => {
    const status = error instanceof AppError ? error.statusCode : 500;
    const message = error instanceof Error ? error.message : String(error);
    if (status >= 500) request.log.error({ err: error }, 'request failed');
    reply.code(status).send({
      error: error instanceof AppError ? error.code : 'internal_error',
      message,
    });
  });

  return app;
}

export async function start() {
  // Lock before migrations/recovery: a second instance must not reset the
  // first instance's in-flight executions and only then fail to bind.
  const lock = acquireInstanceLock(paths.db);
  try {
    return await startLocked();
  } catch (error) {
    lock.release();
    throw error;
  }

  async function startLocked() {
  runMigrations();
  const recovered = recover();
  const portfolio = env.DISABLE_PORTFOLIO_SYNC
    ? { registered: [] as string[], skipped: [] as string[] }
    : syncPortfolioProjects();
  if (portfolio.registered.length > 0) {
    console.log({ registered: portfolio.registered }, 'portfolio projects registered');
  }
  if (portfolio.skipped.length > 0) {
    console.log({ skipped: portfolio.skipped }, 'portfolio projects skipped');
  }
  const preflight = runPreflight();
  if (!preflight.ok) {
    console.warn({
      failed: preflight.checks.filter((check) => check.critical && !check.ok),
    }, 'preflight failed; starting paused');
  }
  setBroadcaster(wsHub.broadcast);
  if (recovered.crashed > 0) {
    eventLog.append({
      type: 'system.recovered',
      level: 'warn',
      payload: { crashedExecutions: recovered.crashed },
    });
  }
  startHeartbeat();
  systemState.start(!preflight.ok);
  startRetention();
  startBackups();
  reconciler.start();

  const app = await buildServer();
  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new Error(
        `port ${env.PORT} is already in use — is another factory instance running? `
        + 'Stop it first (Ctrl-C in its terminal), or set a different PORT.',
      );
    }
    throw error;
  }

  // First boot with only the seeded presets: import the full
  // OpenCode catalog in the background (discovered models start
  // disabled; see syncModels). Never blocks listen; the manual
  // "Import all models" button on the Models page re-runs anytime.
  const catalogCount = db.select({ id: t.models.id }).from(t.models).all().length;
  if (catalogCount <= modelSeeds.length) {
    void discoverModels()
      .then((result) => {
        if (result.added > 0) console.log(result, 'imported models from OpenCode');
      })
      .catch((error) => console.warn({ err: error }, 'model auto-discovery failed — retry via the Models page import button'));
  }

  let closing = false;
  const close = async (signal: string) => {
    if (closing) {
      console.warn(`shutdown already in progress; ignoring second ${signal} — wait up to ~10s`);
      return;
    }
    closing = true;
    try {
      await app.close();
      await shutdown(signal);
    } catch (error) {
      console.error({ err: error, signal }, 'shutdown failed');
    } finally {
      lock.release();
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void close('SIGINT'));
  process.on('SIGTERM', () => void close('SIGTERM'));
  return app;
  }
}

const entry = process.argv[1];
const isMain = entry && pathToFileURL(resolve(entry)).href === import.meta.url;
if (isMain) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
