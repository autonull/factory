#!/usr/bin/env node
// Toy OpenCode stand-in for factory:toy validation. No model calls.
// Mimics an agent finishing one slice: checks a box in the plan file,
// appends progress, and commits. Usage: toy-opencode.mjs run --model X "<prompt>"
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
console.log(`toy agent=${agentIndex >= 0 ? (process.argv[agentIndex + 1] ?? '') : 'default'}`);
if (model.includes('fail503')) {
  console.error('503 service unavailable');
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
  console.log('Status summary');
  console.log(`Branch: ${gitOut(['branch', '--show-current'])}`);
  const dirty = gitOut(['status', '--porcelain']);
  console.log(`Working tree: ${dirty ? `${dirty.split('\n').length} dirty file(s)` : 'clean'}`);
  console.log(`Last commits:\n${gitOut(['log', '--oneline', '-3'])}`);
  console.log(`TODO/plan files: ${todos.join(', ') || 'none'}`);
  for (const name of todos) {
    const open = readFileSync(join(cwd, name), 'utf8').split('\n').filter((line) => /- \[ \]/.test(line)).length;
    console.log(`${name}: ${open} open item(s)`);
  }
  console.log('Next steps:\n1. Review the current plan.\n2. Run targeted checks.\n3. Continue the next queued slice.');
  process.exit(0);
}
// `chatty` streams numbered lines for ~30s before the normal edit +
// commit below, so UI live-scroll behaviour (pin, ↓ live) is testable.
if (model.includes('chatty')) {
  for (let i = 1; i <= 600; i += 1) {
    console.log(`chatty line ${String(i).padStart(4, '0')}`);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
}
let target = pick('Task file');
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
  console.log(`toy agent updated ${target} (nocommit: factory commits)`);
  process.exit(0);
}

execFileSync('git', ['add', '-A'], { cwd, stdio: 'ignore' });
const status = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' });
if (status.trim()) {
  execFileSync('git', ['commit', '--quiet', '-m', 'toy: complete slice'], { cwd, stdio: 'ignore' });
}
console.log(`toy agent updated ${target} and committed`);
