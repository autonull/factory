import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { env, paths } from './config';
import { runMigrations } from './db/migrate';
import { AppError } from './errors';
import { setBroadcaster } from './events/log';
import { executionRoutes } from './executions/routes';
import { interventionRoutes } from './interventions/routes';
import { maintenanceRoutes } from './maintenance/routes';
import { modelRoutes } from './models/routes';
import { reconciler } from './orchestration/reconciler';
import { projectRoutes } from './projects/routes';
import { recover, shutdown } from './system/recovery';
import { systemRoutes } from './system/routes';
import { systemState } from './system/state';
import { taskRoutes } from './tasks/routes';
import { verificationRoutes } from './verification/routes';
import { startHeartbeat, wsHub } from './ws/hub';
import { createWsHandler } from './ws/handler';

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers.cookie', '*.token', '*.apiKey'],
    },
    bodyLimit: 1_000_000,
  });

  await app.register(websocket, { options: { maxPayload: 1_000_000 } });
  app.get('/ws', { websocket: true }, createWsHandler());

  await app.register(projectRoutes);
  await app.register(taskRoutes);
  await app.register(executionRoutes);
  await app.register(modelRoutes);
  await app.register(interventionRoutes);
  await app.register(verificationRoutes);
  await app.register(maintenanceRoutes);
  await app.register(systemRoutes);

  const dashboard = resolve(paths.dashboardDist, 'index.html');
  if (existsSync(dashboard)) {
    await app.register(fastifyStatic, { root: paths.dashboardDist });
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api') || request.raw.url?.startsWith('/ws')) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return reply.sendFile('index.html');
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
  runMigrations();
  recover();
  setBroadcaster(wsHub.broadcast);
  startHeartbeat();
  systemState.start();
  reconciler.start();

  const app = await buildServer();
  await app.listen({ host: env.HOST, port: env.PORT });

  let closing = false;
  const close = async (signal: string) => {
    if (closing) return;
    closing = true;
    try {
      await app.close();
      shutdown(signal);
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void close('SIGINT'));
  process.on('SIGTERM', () => void close('SIGTERM'));
  return app;
}

const entry = process.argv[1];
const isMain = entry && pathToFileURL(resolve(entry)).href === import.meta.url;
if (isMain) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
