#!/usr/bin/env node
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\n');
const prompt = args.at(-1) ?? '';
const sessionIndex = args.indexOf('-s');
const session = sessionIndex >= 0 ? args[sessionIndex + 1] : undefined;
const fork = args.includes('--fork');
const sessionID = session ? (fork ? session + '-fork' : session) : 'ses_new_1';

if (prompt.includes('failalways')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'simulated failure' } }));
  process.exit(1);
}
if (prompt.includes('failonce')) {
  const marker = process.env.FAKE_DIR + '/failed-once';
  if (!existsSync(marker)) {
    writeFileSync(marker, '1');
    console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'simulated failure' } }));
    process.exit(1);
  }
}
if (prompt.includes('sleep')) {
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'sleeping' } }));
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 1000);
} else {
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: (session ? 'continued' : 'hello') + ' ' } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'world' } }));
  console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop' } }));
}