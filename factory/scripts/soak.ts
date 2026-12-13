import { execFileSync } from 'node:child_process';
import {
  mkdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const minutes = Number(process.env.SOAK_MINUTES ?? '60');
if (!Number.isFinite(minutes) || minutes <= 0) {
  throw new Error('SOAK_MINUTES must be a positive number of minutes');
}
const durationMs = Math.round(minutes * 60_000);
const scratch = join(root, 'data', 'soak');
const repo = join(scratch, 'repo');

rmSync(scratch, { recursive: true, force: true });
mkdirSync(repo, { recursive: true });

process.env.DB_PATH = join(scratch, 'factory.db');
process.env.BACKUP_DIR = join(scratch, 'backups');
process.env.START_PAUSED = 'false';
process.env.MAX_EXECUTIONS = process.env.SOAK_MAX_EXECUTIONS ?? '1';
process.env.LOG_RETENTION_DAYS = '1';
process.env.MAX_LOG_MB_PER_PROJECT = '64';

function git(args: string[]) {
  execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
}

git(['init', '--quiet']);
git(['config', 'user.email', 'soak@factory.test']);
git(['config', 'user.name', 'Factory Soak']);
writeFileSync(join(repo, 'README.md'), '# Soak repository\n');
writeFileSync(join(repo, 'TODO.md'), '# Soak task\n- [ ] keep iterating\n');
git(['add', '-A']);
git(['commit', '--quiet', '-m', 'initial']);
git(['checkout', '--quiet', '-b', 'factory-soak']);

const { runMigrations } = await import('../apps/backend/src/db/migrate');
const { recover } = await import('../apps/backend/src/system/recovery');
const { db } = await import('../apps/backend/src/db/client');
const t = await import('../apps/backend/src/db/schema');
const { and, eq } = await import('drizzle-orm');
const projects = await import('../apps/backend/src/projects/service');
const tasks = await import('../apps/backend/src/tasks/service');
const { setAdapter } = await import('../apps/backend/src/executions/service');
const { activeExecutions } = await import('../apps/backend/src/executions/repository');
const { reconciler } = await import('../apps/backend/src/orchestration/reconciler');
const { systemState } = await import('../apps/backend/src/system/state');
const { commitAll } = await import('../apps/backend/src/git/ops');

runMigrations();
recover();

const project = projects.registerProject({
  repoPath: repo,
  config: {
    verificationPolicy: 'none',
    reviewPolicy: 'disabled',
    maxContinuations: 1_000_000,
    executionTimeoutMs: 60_000,
  },
});

let sequence = 0;
setAdapter({
  async run(options) {
    sequence += 1;
    const todo = join(options.cwd, 'TODO.md');
    writeFileSync(todo, `${readFileSync(todo, 'utf8')}\n- soak iteration ${sequence}\n`);
    writeFileSync(join(options.cwd, 'SOAK.md'), `# Soak iteration ${sequence}\n`);
    options.onEvent({ kind: 'stdout', data: `soak ${sequence}\n`, ts: Date.now() });
    commitAll(options.cwd, `factory: soak ${sequence}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
    return { status: 'completed' as const, exitCode: 0, durationMs: 100 };
  },
});

tasks.createTask(project.id, { path: 'TODO.md' });

reconciler.start();
systemState.resume();
const startedAt = Date.now();
while (Date.now() - startedAt < durationMs) {
  await new Promise((resolve) => setTimeout(resolve, 1_000));
}

systemState.pause();
const drainStart = Date.now();
while (activeExecutions().length > 0 && Date.now() - drainStart < 120_000) {
  await new Promise((resolve) => setTimeout(resolve, 500));
}
reconciler.stop();
systemState.stop();

const allTasks = db.select().from(t.tasks).where(eq(t.tasks.projectId, project.id)).all();
const executions = db.select().from(t.executions)
  .where(eq(t.executions.projectId, project.id))
  .all();
const openInterventions = db.select().from(t.interventions)
  .where(and(
    eq(t.interventions.projectId, project.id),
    eq(t.interventions.status, 'open'),
  ))
  .all();
const slots = db.select().from(t.providers).all()
  .reduce((sum, provider) => sum + provider.currentConcurrency, 0);

const summary = {
  durationMinutes: minutes,
  tasks: allTasks.length,
  completed: allTasks.filter((task) => task.status === 'completed').length,
  failed: allTasks.filter((task) => ['failed', 'blocked'].includes(task.status)).length,
  executions: executions.length,
  activeAtEnd: activeExecutions().length,
  leakedSlots: slots,
  openInterventions: openInterventions.length,
  database: process.env.DB_PATH,
  repository: repo,
};
console.log(JSON.stringify(summary, null, 2));

const ok = summary.activeAtEnd === 0
  && summary.leakedSlots === 0
  && summary.failed === 0
  && summary.openInterventions === 0;
process.exit(ok ? 0 : 1);
