import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const template = join(root, 'lab', 'toy-project');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = join(root, 'lab', 'runtime', `toy-project-${stamp}`);

if (!existsSync(template)) throw new Error(`missing toy template: ${template}`);
mkdirSync(dirname(target), { recursive: true });
cpSync(template, target, { recursive: true });
execFileSync('git', ['init', '--quiet', '-b', 'main', target]);
execFileSync('git', ['-C', target, 'config', 'user.email', 'factory@toy.local']);
execFileSync('git', ['-C', target, 'config', 'user.name', 'Factory Toy']);
execFileSync('git', ['-C', target, 'add', '-A']);
execFileSync('git', ['-C', target, 'commit', '--quiet', '-m', 'toy: base']);
console.log(target);
