#!/usr/bin/env node
// Toy OpenCode stand-in for factory:toy validation. No model calls.
// Mimics an agent finishing one slice: checks a box in the plan file,
// appends progress, and commits. Usage: toy-opencode.mjs run --model X "<prompt>"
// With `--format json` it mirrors the real CLI's JSON event shape
// (verified S0, TODO.factory.8.md §7): every event carries a top-level
// `sessionID`; `step_start` comes first, `text` events carry the output
// text, and `step_finish` carries per-step `tokens` + `cost`. `-s <id>`
// continues that session (echoed back), `--fork` mints a new session id,
// and a fresh run mints one — exactly as `opencode run` does.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// `session list` mirror (S2 existence check): ids this toy minted or
// was handed, recorded in a tmpdir registry keyed by cwd so scratch
// repos stay clean. Real opencode lists the cwd project's sessions.
const toySessionsFile = join(
  tmpdir(),
  `factory-toy-sessions-${createHash('sha1').update(process.cwd()).digest('hex').slice(0, 12)}.txt`,
);
if (process.argv.includes('session') && process.argv.includes('list')) {
  if (existsSync(toySessionsFile)) process.stdout.write(readFileSync(toySessionsFile, 'utf8'));
  process.exit(0);
}

if (!process.argv.includes('run')) {
  console.log('toy-opencode 0.0.0');
  process.exit(0);
}

const prompt = process.argv.at(-1) ?? '';
// Pilot-rehearsal behaviours keyed by model identifier (factory:pilot):
// `fail503` = provider outage, `slow` = sleep 15s on first run per repo
// (stop/restart stages), `nocommit` = edit but leave committing to the
// factory (factory_managed stage), `chatty` = stream 600 lines first
// (UI live-scroll checks). Plain toy models are unaffected.
const modelIndex = process.argv.indexOf('--model');
const model = modelIndex >= 0 ? (process.argv[modelIndex + 1] ?? '') : '';
const agentIndex = process.argv.indexOf('--agent');

// --- JSON event mirror (S0 shape) -------------------------------------
const formatIndex = process.argv.indexOf('--format');
const jsonMode = formatIndex >= 0 && process.argv[formatIndex + 1] === 'json';
const sessionIndex = Math.max(process.argv.indexOf('--session'), process.argv.indexOf('-s'));
const requestedSession = sessionIndex >= 0 ? (process.argv[sessionIndex + 1] ?? '') : '';
const fork = process.argv.includes('--fork');
const sessionID = fork || !requestedSession
  ? `ses_toy${randomUUID().replace(/-/g, '').slice(0, 20)}`
  : requestedSession;
const continued = Boolean(requestedSession) && !fork;
try {
  const known = existsSync(toySessionsFile) ? readFileSync(toySessionsFile, 'utf8') : '';
  if (!known.split('\n').includes(sessionID)) appendFileSync(toySessionsFile, `${sessionID}\n`);
} catch { /* registry is best-effort (session list then fails open) */ }
const messageID = `msg_toy${randomUUID().replace(/-/g, '').slice(0, 12)}`;
let partSeq = 0;
const emit = (type, part) => {
  console.log(JSON.stringify({ type, timestamp: Date.now(), sessionID, part }));
};
const say = (text) => {
  if (!jsonMode) {
    console.log(text);
    return;
  }
  partSeq += 1;
  emit('text', {
    id: `prt_toy${messageID.slice(7)}${partSeq}`,
    sessionID,
    messageID,
    type: 'text',
    // Toy output is line-oriented (plain mode added `\n` per line);
    // keep the reconstructed log identical across both modes.
    text: text.endsWith('\n') ? text : `${text}\n`,
    time: { start: Date.now(), end: Date.now() },
  });
};
const finishOk = () => {
  if (jsonMode) {
    emit('step_finish', {
      id: `prt_toy${messageID.slice(7)}finish`,
      sessionID,
      messageID,
      type: 'step-finish',
      reason: 'stop',
      snapshot: 'toy',
      cost: 0,
      tokens: {
        input: continued || fork ? 387 : 1000,
        output: 10,
        reasoning: 0,
        cache: { read: continued || fork ? 8000 : 0, write: 0 },
      },
    });
  }
};
if (jsonMode) {
  emit('step_start', {
    id: `prt_toy${messageID.slice(7)}start`,
    sessionID,
    messageID,
    type: 'step-start',
    snapshot: 'toy',
  });
}

say(`toy agent=${agentIndex >= 0 ? (process.argv[agentIndex + 1] ?? '') : 'default'}`);
if (model.includes('fail503')) {
  if (jsonMode) {
    console.log(JSON.stringify({
      type: 'error',
      timestamp: Date.now(),
      sessionID,
      error: { type: 'provider.failure', message: '503 service unavailable' },
    }));
  } else {
    console.error('503 service unavailable');
  }
  process.exit(1);
}
if (model.includes('slow') && !/do not edit any files/i.test(prompt)) {
  const marker = join(tmpdir(), `factory-pilot-slow-${createHash('sha1').update(process.cwd()).digest('hex').slice(0, 12)}`);
  if (!existsSync(marker)) {
    writeFileSync(marker, 'slept once\n');
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 15_000));
  }
}
const pick = (label) => {
  const match = prompt.match(new RegExp(`${label}: (.+)`));
  return match?.[1]?.trim().replace(/\s+$/, '') ?? '';
};

const cwd = process.cwd();

// Read-only quick prompts (e.g. "Summarize status") must not edit or commit.
if (/do not edit any files/i.test(prompt)) {
  const gitOut = (args) => {
    try {
      return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    } catch {
      return '';
    }
  };
  const todos = readdirSync(cwd).filter((name) => name.endsWith('.md') && /todo|plan/i.test(name));
  say('Status summary');
  say(`Branch: ${gitOut(['branch', '--show-current'])}`);
  const dirty = gitOut(['status', '--porcelain']);
  say(`Working tree: ${dirty ? `${dirty.split('\n').length} dirty file(s)` : 'clean'}`);
  say(`Last commits:\n${gitOut(['log', '--oneline', '-3'])}`);
  say(`TODO/plan files: ${todos.join(', ') || 'none'}`);
  for (const name of todos) {
    const open = readFileSync(join(cwd, name), 'utf8').split('\n').filter((line) => /- \[ \]/.test(line)).length;
    say(`${name}: ${open} open item(s)`);
  }
  say('Next steps:\n1. Review the current plan.\n2. Run targeted checks.\n3. Continue the next queued slice.');
  finishOk();
  process.exit(0);
}
// `chatty` streams numbered lines for ~30s before the normal edit +
// commit below, so UI live-scroll behaviour (pin, ↓ live) is testable.
if (model.includes('chatty')) {
  for (let i = 1; i <= 600; i += 1) {
    say(`chatty line ${String(i).padStart(4, '0')}`);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
}
let target = pick('Turn file');
if (!target || target === '{{task.path}}') target = '';
const plan = pick('Plan file');
if (plan && plan !== '{{task.plan}}' && existsSync(join(cwd, plan))) target = plan;
if (!target || !existsSync(join(cwd, target))) target = 'TOY-RUN.md';

const path = join(cwd, target);
let content = existsSync(path) ? readFileSync(path, 'utf8') : `# Toy run\n`;
if (/- \[ \]/.test(content)) {
  content = content.replace(/- \[ \]/, '- [x]');
} else if (target.endsWith('.md')) {
  content += '- [x] toy slice\n';
}
content += `- toy: completed at ${new Date().toISOString()}\n`;
writeFileSync(path, content);
if (model.includes('nocommit')) {
  say(`toy agent updated ${target} (nocommit: factory commits)`);
  finishOk();
  process.exit(0);
}

execFileSync('git', ['add', '-A'], { cwd, stdio: 'ignore' });
const status = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' });
if (status.trim()) {
  execFileSync('git', ['commit', '--quiet', '-m', 'toy: complete slice'], { cwd, stdio: 'ignore' });
}
say(`toy agent updated ${target} and committed`);
finishOk();
