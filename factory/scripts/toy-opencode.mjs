#!/usr/bin/env node
// Toy OpenCode stand-in for factory:toy validation. No model calls.
// Mimics an agent finishing one slice: checks a box in the plan file,
// appends progress, and commits. Usage: toy-opencode.mjs run --model X "<prompt>"
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (!process.argv.includes('run')) {
  console.log('toy-opencode 0.0.0');
  process.exit(0);
}

const prompt = process.argv.at(-1) ?? '';
const pick = (label) => {
  const match = prompt.match(new RegExp(`${label}: (.+)`));
  return match?.[1]?.trim().replace(/\s+$/, '') ?? '';
};

const cwd = process.cwd();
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

execFileSync('git', ['add', '-A'], { cwd, stdio: 'ignore' });
const status = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' });
if (status.trim()) {
  execFileSync('git', ['commit', '--quiet', '-m', 'toy: complete slice'], { cwd, stdio: 'ignore' });
}
console.log(`toy agent updated ${target} and committed`);
