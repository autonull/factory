import { mkdtempSync, writeFileSync, chmodSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { execFileSync } from 'child_process';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { resolve, dirname } from 'path';

const dir = mkdtempSync(join(tmpdir(), 'factory2-test-'));
const fake = join(dir, 'fake-opencode.mjs');
writeFileSync(fake, `
#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);

// Handle 'opencode api GET /api/model?providerID=...' for context window lookup - DON'T LOG THIS
if (args[0] === 'api' && args[1] === 'GET' && args[2]?.startsWith('/api/model')) {
  const provider = args[2].split('=')[1]?.split('&')[0];
  if (provider === 'cacheprov') process.exit(1);
  const ids = ['model', 'spare', 'third', 'primary', 'secondary'];
  console.log(JSON.stringify({ data: ids.map((id) => ({ providerID: provider, modelID: id, id, limit: { context: 10000 } })) }));
  process.exit(0);
}
if (args[0] === '--version') {
  console.log('1.0.0');
  process.exit(0);
}

if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\\n');
const prompt = args.at(-1) ?? '';
const sessionIndex = args.indexOf('-s');
const session = sessionIndex >= 0 ? args[sessionIndex + 1] : undefined;
const fork = args.includes('--fork');
const sessionID = session ? (fork ? session + '-fork' : session) : 'ses_new_1';
const modelArg = args[args.indexOf('--model') + 1] ?? '';

if (prompt.includes('failprimary') && modelArg.includes('primary')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'primary model unavailable' } }));
  process.exit(1);
}

if (prompt.includes('failalways')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'simulated failure' } }));
  process.exit(1);
}
if (prompt.includes('failonce')) {
  const marker = process.env.FAKE_DIR + '/failed-once-' + modelArg.replace(/[^a-z0-9]/gi, '_');
  if (!existsSync(marker)) {
    writeFileSync(marker, '1');
    console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'simulated failure' } }));
    process.exit(1);
  }
}
if (prompt.includes('contextoverflow') && args.includes('-s')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'context length exceeded: input is too long' } }));
  process.exit(1);
}
if (prompt.includes('with-tool')) {
  console.log(JSON.stringify({ type: 'reasoning', sessionID, part: { type: 'reasoning', text: 'checking the file' } }));
  console.log(JSON.stringify({ type: 'tool_use', sessionID, part: { type: 'tool', tool: 'read', state: { status: 'completed', input: { path: '/tmp/example.md' }, output: 'Read file\\n1: hello' } } }));
}
const bump = (name) => {
  const file = process.env.FAKE_DIR + '/loop-' + name;
  let n = 0;
  try { n = Number(readFileSync(file, 'utf8')) || 0; } catch {}
  n += 1;
  writeFileSync(file, String(n));
  return n;
};
if (prompt.includes('loop-progress') || prompt === 'continue') {
  const n = bump('progress');
  const finish = (tokens) => console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'worked ' + n + '; Plan progress: ' + (n >= 2 ? 100 : 50) + '%' } }));
  finish({ input: 2000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } });
} else if (prompt.includes('loop-fresh')) {
  const n = bump('fresh');
  const finish = (tokens) => console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'worked ' + n + '; Plan progress: ' + (n >= 2 ? 100 : 50) + '%' } }));
  finish({ input: 6000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } });
} else if (prompt.includes('holdthen')) {
  if (args.includes('-s')) {
    console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'continued after stop' } }));
    console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop' } }));
  } else {
    console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'holding' } }));
    process.on('SIGTERM', () => {});
    setInterval(() => console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: ' holding' } })), 300);
  }
} else if (prompt.includes('splitline')) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const events = [
    { type: 'step_start', sessionID: 'ses_split', part: { type: 'step-start' } },
    { type: 'text', sessionID: 'ses_split', part: { type: 'text', text: 'héllo ✓ world' } },
    { type: 'step_finish', sessionID: 'ses_split', part: { type: 'step-finish', reason: 'stop' } },
  ];
  for (const event of events) {
    const line = Buffer.from(JSON.stringify(event) + '\\n');
    const cut = event.part.type === 'text'
      ? line.indexOf(Buffer.from('✓')) + 1
      : Math.floor(line.length / 2);
    process.stdout.write(line.subarray(0, cut));
    await wait(40);
    process.stdout.write(line.subarray(cut));
  }
} else if (prompt.includes('sleep')) {
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'sleeping' } }));
  console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', tokens: { input: 3000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } } } }));
  process.on('SIGTERM', () => {});
  setInterval(() => console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'still sleeping' } })), 500);
} else if (prompt.includes('stall')) {
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'starting stall' } }));
  await new Promise(r => setTimeout(r, 5000));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'stall done' } }));
} else {
  console.log(JSON.stringify({ type: 'step_start', sessionID, part: { type: 'step-start' } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'ok' } }));
  console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens: { input: 100, output: 50, reasoning: 0, cache: { read: 0, write: 0 } } }));
}
`);
chmodSync(fake, 0o755);
const repo = join(dir, 'repo');
mkdirSync(repo);
writeFileSync(join(repo, 'TODO.md'), '# TODO\n');
execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'ignore' });
execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--allow-empty', '-m', 'init'], { cwd: repo, stdio: 'ignore' });

const root = dirname(fileURLToPath(import.meta.url));
const port = 18000 + Math.floor(Math.random() * 1000);
const logFile = join(dir, 'fake.log');
const server = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(port),
    DB_PATH: join(dir, 'factory2.db'),
    OPENCODE_BIN: fake,
    FAKE_DIR: dir,
    FAKE_LOG: logFile,
    FACTORY_EVENT_LOG: join(dir, 'events.jsonl'),
    FACTORY_MODEL: 'fake/model',
    FACTORY_FALLBACK_MODELS: 'fake/spare',
    FACTORY_COOLDOWN_MS: '10',
    FACTORY_CONTINUE_GAP_MS: '20',
    FACTORY_CONTEXT_WINDOW_TOKENS: '10000',
    FACTORY_CONTEXT_THRESHOLD: '30',
    FACTORY_FIRST_OUTPUT_TIMEOUT_MS: '1500',
    FACTORY_STALL_TIMEOUT_MS: '1500',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

server.stdout?.on('data', (d) => console.log('SERVER OUT:', d.toString()));
server.stderr?.on('data', (d) => console.log('SERVER ERR:', d.toString()));

setTimeout(async () => {
  const WebSocket = (await import('ws')).default;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  ws.on('open', () => {
    console.log('Connected');
    ws.send(JSON.stringify({id: 1, method: 'project.add', params: {repoPath: repo}}));
  });
  ws.on('message', (data) => {
    console.log('Received:', data.toString());
    ws.close();
    server.kill();
    process.exit(0);
  });
  ws.on('error', (err) => {
    console.error('Error:', err);
    server.kill();
    process.exit(1);
  });
  setTimeout(() => { console.error('Timeout'); server.kill(); process.exit(1); }, 5000);
}, 2000);