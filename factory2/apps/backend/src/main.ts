/**
 * Factory v2 — minimal OpenCode task runner.
 *
 * Queue plan files and prompts per repo, run `opencode run` on them, stream
 * the model's text output live, mark done/failed. One model via
 * FACTORY_MODEL, one task at a time.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { MODEL, PORT } from './config';
import { db, snapshot } from './db';
import { setSink } from './bus';
import { handle } from './handlers';
import { healOnStartup, shutdown, tick } from './runner';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DASHBOARD_DIR = resolve(root, 'apps/dashboard');
const clients = new Set<WebSocket>();

function broadcast(message: unknown) {
  const data = JSON.stringify(message);
  for (const ws of clients) {
    try {
      if (ws.readyState === 1) ws.send(data);
    } catch { /* socket dropped mid-send */ }
  }
}
setSink(broadcast);

const FILES: Record<string, string> = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
};
const TYPES: Record<string, string> = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
};

const server = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0] ?? '/';
  const file = FILES[path];
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[file.split('.').pop() ?? ''] ?? 'text/plain' });
  res.end(readFileSync(resolve(DASHBOARD_DIR, file)));
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ type: 'snapshot', snapshot: snapshot(MODEL) }));
  ws.on('close', () => clients.delete(ws));
  ws.on('message', (data) => {
    let msg: { id?: unknown; method?: unknown; params?: Record<string, unknown> };
    try {
      msg = JSON.parse(String(data)) as typeof msg;
    } catch {
      return;
    }
    try {
      const result = handle(String(msg.method ?? ''), msg.params ?? {});
      ws.send(JSON.stringify({ id: msg.id, result }));
    } catch (error) {
      ws.send(JSON.stringify({ id: msg.id, error: error instanceof Error ? error.message : String(error) }));
    }
  });
});

healOnStartup();

function exit() {
  server.close();
  db.close();
  process.exit(0);
}
process.on('SIGINT', () => shutdown(exit));
process.on('SIGTERM', () => shutdown(exit));

setInterval(tick, 2_000);
server.listen(PORT, () => {
  console.log(`factory2 listening on http://localhost:${PORT}`);
  tick();
});
