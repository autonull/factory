import { execFileSync } from 'node:child_process';
import { eq } from 'drizzle-orm';
import { ACTIVE_EXEC_STATUSES } from '@factory/shared';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ulid } from 'ulid';
import type { ExecStatus, ExecTemplate, Suite } from '@factory/shared';
import type {
  AdapterRunOptions, AdapterRunResult, IOpenCodeAdapter,
} from '../apps/backend/src/executions/adapter';
export type Harness = Awaited<ReturnType<typeof loadModules>>;

export function testDbPath() {
  return join(mkdtempSync(join(tmpdir(), 'factory-db-')), 'factory.db');
}

export const sleep = (ms: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

export async function loadModules() {
  const { db } = await import('../apps/backend/src/db/client');
  const schema = await import('../apps/backend/src/db/schema');
  const { runMigrations } = await import('../apps/backend/src/db/migrate');
  const handlers = await import('../apps/backend/src/orchestration/handlers/index');
  const { recover } = await import('../apps/backend/src/system/recovery');
  const { setAdapter } = await import('../apps/backend/src/executions/service');
  const { eventLog, setBroadcaster } = await import('../apps/backend/src/events/log');
  const projects = await import('../apps/backend/src/projects/service');
  const methods = await import('../apps/backend/src/ws/methods');
  const { selector } = await import('../apps/backend/src/models/selector');
  const { buildServer } = await import('../apps/backend/src/main');

  runMigrations();
  recover();

  return {
    db, schema, handlers, recover, setAdapter, eventLog, setBroadcaster,
    selector, buildServer, projects, methods,
  };
}

export function enqueue(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
  paths: string[],
) {
  for (const path of paths) {
    harness.methods.callMethod('task.create', { projectId, path });
  }
}

export function createRepo(
  files: Record<string, string>,
  opts?: { dir?: string; git?: boolean },
) {
  const repo = opts?.dir ?? mkdtempSync(join(tmpdir(), 'factory-repo-'));
  mkdirSync(repo, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const path = join(repo, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, content);
  }
  if (opts?.git === false) return repo;
  execFileSync('git', ['init', '--quiet', repo]);
  execFileSync('git', ['-C', repo, 'config', 'user.email', 'factory@test']);
  execFileSync('git', ['-C', repo, 'config', 'user.name', 'Factory Test']);
  execFileSync('git', ['-C', repo, 'add', '-A']);
  execFileSync('git', ['-C', repo, 'commit', '--quiet', '-m', 'initial']);
  execFileSync('git', ['-C', repo, 'checkout', '--quiet', '-b', 'factory-test']);
  return repo;
}

/** Register a fresh scratch repo with the given files (and optional
 * project config) — the inline-createRepo registration most tests do. */
export function registerRepo(
  harness: Awaited<ReturnType<typeof loadModules>>,
  files: Record<string, string>,
  config?: Record<string, unknown>,
) {
  return harness.projects.registerProject({
    repoPath: createRepo(files),
    ...(config ? { config } : {}),
  });
}

export function completionAdapter(): IOpenCodeAdapter {
  return {
    async run(options: AdapterRunOptions): Promise<AdapterRunResult> {
      const match = options.prompt.match(/Task file: (.+)/);
      if (match?.[1]) {
        const file = join(options.cwd, match[1].trim());
        writeFileSync(file, `${readIfPresent(file)}\n<!-- factory:status: complete -->\n`);
      }
      options.onEvent({ kind: 'stdout', data: 'completed task\n', ts: Date.now() });
      execFileSync('git', ['-C', options.cwd, 'add', '-A']);
      try {
        execFileSync('git', ['-C', options.cwd, 'commit', '--quiet', '-m', 'factory: test completion']);
      } catch {
        // Nothing changed; the commit association still has a valid base.
      }
      options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
      return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
    },
  };
}

function readIfPresent(path: string) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

export async function waitFor<T>(
  read: () => T | null | undefined | false,
  timeoutMs = 5_000,
): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('waitFor timeout');
}

/** Step a project through the orchestration handlers until it reaches
 * `target` (the driver several suites used to copy verbatim). */
export async function driveToState(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
  target: string,
  opts?: {
    maxSteps?: number;
    /** Return true to skip dispatch this step (e.g. restart-recover mid-run). */
    onStep?: (project: Parameters<typeof harness.handlers.onIdle>[0]) => boolean | Promise<boolean>;
  },
) {
  const { db, schema: t, handlers } = harness;
  type ProjectRow = Parameters<typeof handlers.onIdle>[0];
  const executionDone = (project: ProjectRow) => waitFor(() => {
    const execution = project.currentExecutionId
      ? db.select().from(t.executions)
        .where(eq(t.executions.id, project.currentExecutionId))
        .get()
      : null;
    return execution && !ACTIVE_EXEC_STATUSES.includes(execution.status)
      ? execution
      : null;
  }, 20_000);
  const simple: Record<string, (project: ProjectRow) => Promise<unknown>> = {
    idle: handlers.onIdle,
    selecting: handlers.onSelecting,
    preparing: handlers.onPreparing,
    checking: handlers.onChecking,
    committing: handlers.onCommitting,
    advancing: handlers.onAdvancing,
  };
  for (let step = 0; step < (opts?.maxSteps ?? 160); step += 1) {
    const project = db.select().from(t.projects)
      .where(eq(t.projects.id, projectId))
      .get();
    if (!project) throw new Error('project disappeared');
    if (project.state === target) return project;
    if (opts?.onStep && await opts.onStep(project)) continue;
    if (project.state === 'executing') {
      await executionDone(project);
      await handlers.onExecuting(project);
    } else if (project.state === 'reviewing') {
      await executionDone(project);
      await handlers.onReviewing(project);
    } else if (project.state === 'verifying') {
      await waitFor(() => {
        const run = project.currentVerificationRunId
          ? db.select().from(t.verificationRuns)
            .where(eq(t.verificationRuns.id, project.currentVerificationRunId))
            .get()
          : null;
        return run && run.status !== 'running' ? run : null;
      }, 20_000);
      await handlers.onVerifying(project);
    } else if (simple[project.state]) {
      await simple[project.state]!(project);
    } else {
      throw new Error(`unexpected state ${project.state}`);
    }
  }
  throw new Error('driver did not reach target');
}
/** One orchestration step for `projectId` (paused/blocked/finished: no-op).
 * While executing, waits briefly for the run to settle, then re-dispatches
 * onExecuting with a fresh row — the interleaved driver parallel lanes need. */
export async function stepProject(
  harness: Harness,
  projectId: string,
  opts?: { executionWaitMs?: number },
) {
  const { db, schema: t, handlers } = harness;
  const load = () => db.select().from(t.projects)
    .where(eq(t.projects.id, projectId))
    .get()!;
  const project = load();
  switch (project.state) {
    case 'idle': await handlers.onIdle(project); break;
    case 'selecting': await handlers.onSelecting(project); break;
    case 'preparing': await handlers.onPreparing(project); break;
    case 'executing':
      try {
        await waitFor(() => {
          const execution = project.currentExecutionId
            ? db.select().from(t.executions)
              .where(eq(t.executions.id, project.currentExecutionId))
              .get()
            : null;
          return execution && !ACTIVE_EXEC_STATUSES.includes(execution.status) ? execution : null;
        }, opts?.executionWaitMs ?? 300);
      } catch { /* still running: fine */ }
      await handlers.onExecuting(load());
      break;
    case 'checking': await handlers.onChecking(project); break;
    case 'reviewing': await handlers.onReviewing(project); break;
    case 'verifying': await handlers.onVerifying(project); break;
    case 'committing': await handlers.onCommitting(project); break;
    case 'advancing': await handlers.onAdvancing(project); break;
    default: break; // paused / blocked / finished: nothing to drive
  }
  return load();
}
/** Adapter that fails its first run, then completes like `completionAdapter`. */
export function failFirstAdapter(error = '503 service unavailable') {
  const complete = completionAdapter();
  let calls = 0;
  const adapter: IOpenCodeAdapter = {
    async run(options: AdapterRunOptions): Promise<AdapterRunResult> {
      calls += 1;
      if (calls === 1) return { status: 'failed', exitCode: 1, durationMs: 1, error };
      return complete.run(options);
    },
  };
  return { adapter, calls: () => calls };
}
/** Adapter that blocks gated runs until released (or aborted); ungated runs complete at once. */
export function gatedAdapter(
  complete: IOpenCodeAdapter = completionAdapter(),
  gate: (options: AdapterRunOptions) => boolean = () => true,
) {
  const pending = new Map<string, () => Promise<void>>();
  const adapter: IOpenCodeAdapter = {
    run(options: AdapterRunOptions): Promise<AdapterRunResult> {
      if (!gate(options)) return complete.run(options);
      return new Promise((resolve) => {
        let settled = false;
        const done = (result: AdapterRunResult) => {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        };
        options.signal.addEventListener('abort', () => {
          done({ status: 'stopped', exitCode: null, durationMs: 1, error: 'stopped' });
        }, { once: true });
        pending.set(options.cwd, async () => {
          const result = await complete.run(options);
          done({
            status: result.status === 'completed' ? 'completed' : 'stopped',
            exitCode: result.exitCode,
            durationMs: result.durationMs,
          });
        });
      });
    },
  };
  return {
    adapter,
    async release(cwd: string) {
      const run = pending.get(cwd);
      pending.delete(cwd);
      await run?.();
    },
    async releaseAll() {
      const runs = [...pending.values()];
      pending.clear();
      for (const run of runs) await run();
    },
    pending: () => pending.size,
  };
}
/** Insert an execution row directly (the fixture recovery tests plant). */
export function insertExecution(
  harness: Harness,
  values: {
    id: string;
    projectId: string;
    modelId: string;
    providerId: string;
    taskId?: string | null;
    status?: ExecStatus;
    pid?: number | null;
    template?: ExecTemplate;
  },
) {
  harness.db.insert(harness.schema.executions).values({
    id: values.id,
    projectId: values.projectId,
    modelId: values.modelId,
    providerId: values.providerId,
    taskId: values.taskId ?? null,
    template: values.template ?? 'continue',
    status: values.status ?? 'running',
    pid: values.pid ?? null,
  }).run();
}
/** Insert an enabled backup provider+model (priority 200) for failover tests. */
export function addBackupModel(
  harness: Harness,
  opts?: { name?: string; identifier?: string; displayName?: string },
) {
  const { db, schema: t } = harness;
  const providerId = ulid();
  db.insert(t.providers).values({
    id: providerId,
    name: opts?.name ?? 'backup',
    connection: 'default',
    type: 'custom',
    maxConcurrency: 1,
    health: 'healthy',
  }).run();
  const modelId = ulid();
  db.insert(t.models).values({
    id: modelId,
    providerId,
    identifier: opts?.identifier ?? 'backup/model',
    displayName: opts?.displayName ?? 'backup model',
    priority: 200,
    availability: 'available',
  }).run();
  return { providerId, modelId };
}
/** A `node -e <script>` test suite (the fixture shape verification tests run). */
export function nodeSuite(
  script: string,
  name = 'unit',
  opts?: { timeoutMs?: number; filePatterns?: string[] },
): Suite {
  return {
    name,
    tool: 'node',
    type: 'test',
    command: process.execPath,
    args: ['-e', script],
    filePatterns: opts?.filePatterns ?? ['package.json'],
    timeoutMs: opts?.timeoutMs ?? 10_000,
  };
}
/** Replace a project's detected verification suites. */
export function setProjectSuites(harness: Harness, projectId: string, suites: Suite[]) {
  const { db, schema: t } = harness;
  const project = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!;
  db.update(t.projects).set({
    meta: { ...project.meta, detected: { suites } },
  }).where(eq(t.projects.id, projectId)).run();
}
/** Wait for a project's latest verification run to reach a terminal status. */
export function waitForTerminalVerificationRun(harness: Harness, projectId: string) {
  const { db, schema: t } = harness;
  return waitFor(() => {
    const run = db.select().from(t.verificationRuns)
      .where(eq(t.verificationRuns.projectId, projectId))
      .all().at(-1);
    return run && run.status !== 'running' ? run : null;
  }, 10_000);
}
