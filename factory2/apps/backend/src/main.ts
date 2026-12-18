/**
 * Factory v2 — minimal OpenCode task runner.
 * Fastify + WebSocket + static file serving.
 */
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { HOST, MODEL, PORT, config } from './config.js';
import { db, snapshot, limits } from './db.js';
import { handle } from './handlers.js';
import { healOnStartup, shutdown } from './runner.js';
import { on } from '../../../packages/core/src/events.js';
import { runPreflight } from '../../../packages/core/src/preflight.js';

const root = resolve(fileURLToPath(import.meta.url), '../../../..');
const DASHBOARD_DIR = resolve(root, 'apps/dashboard');

const app = Fastify({ logger: false });

await app.register(fastifyWebsocket);
await app.register(fastifyStatic, {
  root: DASHBOARD_DIR,
  prefix: '/',
  index: ['index.html'],
});

const clients = new Set<import('ws').WebSocket>();

function broadcast(message: unknown) {
  const data = JSON.stringify(message);
  for (const ws of clients) {
    try {
      if (ws.readyState === 1) ws.send(data);
    } catch { /* socket dropped mid-send */ }
  }
}

app.get('/ws', { websocket: true }, (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ type: 'snapshot', snapshot: snapshot(MODEL) }));
  ws.on('close', () => clients.delete(ws));
  ws.on('message', async (data) => {
    let msg: { id?: unknown; method?: unknown; params?: Record<string, unknown> };
    try {
      msg = JSON.parse(String(data)) as typeof msg;
    } catch {
      return;
    }
    try {
      const result = await handle(String(msg.method ?? ''), msg.params ?? {});
      ws.send(JSON.stringify({ id: msg.id, result }));
    } catch (error) {
      ws.send(JSON.stringify({ id: msg.id, error: error instanceof Error ? error.message : String(error) }));
    }
  });
});

healOnStartup();

// Forward internal events to WebSocket clients
on('snapshot', (data) => broadcast({ type: 'snapshot', snapshot: { ...data, limits } }));
on('event', (data) => broadcast({ type: 'event', event: data }));
on('output', (data) => broadcast({ type: 'output', runId: data.runId, text: data.text }));

async function exit() {
  // Give WebSocket messages time to flush
  await new Promise(r => setTimeout(r, 500));
  await app.close();
  db.close();
  process.exit(0);
}
process.on('SIGINT', () => shutdown().then(exit));
process.on('SIGTERM', () => shutdown().then(exit));

function listenUrls() {
  const urls = [`http://localhost:${PORT}`];
  if (HOST === '0.0.0.0' || HOST === '::') {
    for (const nets of Object.values(networkInterfaces())) {
      for (const net of nets ?? []) {
        if (net.family === 'IPv4' && !net.internal) urls.push(`http://${net.address}:${PORT}`);
      }
    }
  } else {
    urls.push(`http://${HOST}:${PORT}`);
  }
  return [...new Set(urls)];
}

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`factory2 listening on ${listenUrls().join('  ')}  (bind ${HOST}:${PORT})`);
  runPreflight({ db, config }, root);
} catch (err) {
  console.error(err);
  process.exit(1);
}