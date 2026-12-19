/**
 * Factory v2 — minimal OpenCode task runner.
 * Fastify + WebSocket + static file serving.
 */
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { closeSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { HOST, MODEL, PORT, config } from './config.js';
import { db, snapshot, limits } from './db.js';
import { handle } from './handlers.js';
import { healOnStartup, runRetention, shutdown } from './runner.js';
import { on } from '../../../packages/core/src/events.js';
import { runPreflight } from '../../../packages/core/src/preflight.js';
import { resolveDbPath } from '../../../packages/core/src/store.js';
import { createLogger } from '../../../packages/core/src/logger.js';

const root = resolve(fileURLToPath(import.meta.url), '../../../..');
const DASHBOARD_DIR = resolve(root, 'apps/dashboard');

const log = createLogger('factory2');

const LOCK_FILE = `${resolveDbPath()}.lock`;

function acquireInstanceLock(): void {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(LOCK_FILE, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      let pid: number | null = null;
      try {
        const parsed = Number(readFileSync(LOCK_FILE, 'utf8').trim());
        if (Number.isInteger(parsed) && parsed > 0) pid = parsed;
      } catch { /* unreadable lock: treat as stale */ }
      let alive = false;
      if (pid !== null) {
        try {
          process.kill(pid, 0);
          alive = true;
        } catch (error) {
          alive = (error as NodeJS.ErrnoException).code === 'EPERM';
        }
      } else {
        let ageMs = Infinity;
        try { ageMs = Date.now() - statSync(LOCK_FILE).mtimeMs; } catch { /* vanished */ }
        if (ageMs < 5_000) {
          console.error(`factory2: lock ${LOCK_FILE} is being created by another instance; retry in a moment.`);
          process.exit(1);
        }
      }
      if (alive) {
        console.error(`factory2: another instance (pid ${pid}) is already using ${LOCK_FILE}. Stop it or set a different DB_PATH.`);
        process.exit(1);
      }
      try { unlinkSync(LOCK_FILE); } catch { /* another starter won the race */ }
    }
  }
  console.error(`factory2: could not acquire instance lock ${LOCK_FILE}`);
  process.exit(1);
}

function releaseInstanceLock(): void {
  try {
    if (readFileSync(LOCK_FILE, 'utf8').trim() === String(process.pid)) unlinkSync(LOCK_FILE);
  } catch { /* already removed */ }
}

acquireInstanceLock();
process.on('exit', releaseInstanceLock);

const app = Fastify({ logger: false });

await app.register(fastifyWebsocket);
await app.register(fastifyStatic, {
  root: DASHBOARD_DIR,
  prefix: '/',
  index: ['index.html'],
});

// Health check endpoint (for load balancers, monitoring)
app.get('/health', async () => {
  const dbOk = db.prepare('SELECT 1').get() !== undefined;
  return { status: dbOk ? 'ok' : 'degraded', timestamp: Date.now(), uptime: process.uptime() };
});

// Metrics endpoint (JSON for Prometheus/Grafana scraping; Prometheus text with ?format=prometheus or Accept: text/plain)
app.get('/metrics', async (req, reply) => {
  const projects = db.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number };
  const tasks = db.prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number };
  const runs = db.prepare('SELECT COUNT(*) AS n FROM runs').get() as { n: number };
  const events = db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number };
  const models = db.prepare('SELECT COUNT(*) AS n FROM models').get() as { n: number };
  const queuedTasks = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'queued'").get() as { n: number };
  const runningTasks = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'running'").get() as { n: number };
  const runningRuns = db.prepare("SELECT COUNT(*) AS n FROM runs WHERE status = 'running'").get() as { n: number };
  const mem = process.memoryUsage();
  const metrics = {
    timestamp: Date.now(),
    uptime_seconds: Math.floor(process.uptime()),
    projects: projects.n,
    tasks_total: tasks.n,
    tasks_queued: queuedTasks.n,
    tasks_running: runningTasks.n,
    runs_total: runs.n,
    runs_running: runningRuns.n,
    events: events.n,
    models: models.n,
    memory: {
      rss_bytes: mem.rss,
      heap_used_bytes: mem.heapUsed,
      heap_total_bytes: mem.heapTotal,
      external_bytes: mem.external,
    },
    cpu: process.cpuUsage(),
  };
  const query = (req.query ?? {}) as { format?: string };
  const wantsPrometheus = query.format === 'prometheus' || query.format === 'prom'
    || String(req.headers.accept ?? '').includes('text/plain');
  if (!wantsPrometheus) return metrics;
  const gauges: Array<[string, number, string]> = [
    ['factory2_uptime_seconds', metrics.uptime_seconds, 'Process uptime in seconds'],
    ['factory2_projects', metrics.projects, 'Projects in the workspace'],
    ['factory2_tasks_total', metrics.tasks_total, 'Tasks in the database'],
    ['factory2_tasks_queued', metrics.tasks_queued, 'Tasks waiting in the queue'],
    ['factory2_tasks_running', metrics.tasks_running, 'Tasks currently running'],
    ['factory2_runs_total', metrics.runs_total, 'Runs in the database'],
    ['factory2_runs_running', metrics.runs_running, 'Runs currently running'],
    ['factory2_events', metrics.events, 'Retained events'],
    ['factory2_models', metrics.models, 'Configured models'],
    ['factory2_memory_rss_bytes', metrics.memory.rss_bytes, 'Resident set size in bytes'],
    ['factory2_memory_heap_used_bytes', metrics.memory.heap_used_bytes, 'Heap used in bytes'],
    ['factory2_memory_heap_total_bytes', metrics.memory.heap_total_bytes, 'Heap total in bytes'],
    ['factory2_memory_external_bytes', metrics.memory.external_bytes, 'External memory in bytes'],
  ];
  const cpu = process.cpuUsage();
  gauges.push(
    ['factory2_cpu_user_seconds', cpu.user / 1_000_000, 'CPU user time in seconds'],
    ['factory2_cpu_system_seconds', cpu.system / 1_000_000, 'CPU system time in seconds'],
  );
  const lines: string[] = [];
  for (const [name, value, help] of gauges) {
    lines.push(
      `# HELP ${name} ${help}`,
      `# TYPE ${name} gauge`,
      `${name} ${Number.isInteger(value) ? value : value.toFixed(6)}`,
    );
  }
  lines.push('# EOF');
  return reply.type('text/plain; version=0.0.4; charset=utf-8').send(lines.join('\n') + '\n');
});

const clients = new Map<string, import('ws').WebSocket>();

function broadcast(message: unknown) {
  const data = JSON.stringify(message);
  for (const ws of clients.values()) {
    try {
      if (ws.readyState === 1) ws.send(data);
    } catch { /* socket dropped mid-send */ }
  }
}

app.get('/ws', { websocket: true }, (ws, req) => {
  const clientId = `${req.socket.remoteAddress}:${req.socket.remotePort}:${Date.now()}`;
  clients.set(clientId, ws);
  log.info('[ws] client connected: %s (%d total)', clientId, clients.size);
  ws.send(JSON.stringify({ type: 'snapshot', snapshot: snapshot(MODEL) }));

  // Heartbeat: ping every 60s, close if no pong within 120s (background tabs throttle)
  let lastPong = Date.now();
  const pingTimer = setInterval(() => {
    if (ws.readyState !== 1) {
      clearInterval(pingTimer);
      clients.delete(clientId);
      return;
    }
    if (Date.now() - lastPong > 120_000) {
      log.warn('[ws] client %s heartbeat timeout, closing', clientId);
      ws.close(1008, 'heartbeat timeout');
      clearInterval(pingTimer);
      clients.delete(clientId);
      return;
    }
    try { ws.ping(); } catch { /* socket may be closing */ }
  }, 60_000);
  pingTimer.unref();

  ws.on('pong', () => { lastPong = Date.now(); });

  ws.on('close', (code) => {
    clearInterval(pingTimer);
    clients.delete(clientId);
    log.info('[ws] client disconnected: %s (code=%d, %d remaining)', clientId, code, clients.size);
  });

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
runRetention();
const retentionTimer = setInterval(() => runRetention(), 24 * 60 * 60 * 1000);
retentionTimer.unref();

// Periodic database maintenance (vacuum + analyze)
const maintenanceTimer = setInterval(() => {
  try {
    log.info('[db] running vacuum and analyze');
    db.exec('VACUUM');
    db.exec('ANALYZE');
    log.info('[db] maintenance complete');
  } catch (error) {
    log.error('[db] maintenance failed: %s', error instanceof Error ? error.message : String(error));
  }
}, 7 * 24 * 60 * 60 * 1000); // weekly
maintenanceTimer.unref();

// Forward internal events to WebSocket clients
on('snapshot', (data) => broadcast({ type: 'snapshot', snapshot: { ...data, limits } }));
on('event', (data) => broadcast({ type: 'event', event: data }));
on('output', (data) => broadcast({ type: 'output', runId: data.runId, text: data.text }));
on('context', (data) => broadcast({ type: 'context', ...data }));

// Periodic log of active connections
setInterval(() => {
  if (clients.size > 0) log.info('[ws] active connections: %d', clients.size);
}, 60_000);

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
  await runPreflight({ db, config }, root);
} catch (err) {
  console.error(err);
  process.exit(1);
}