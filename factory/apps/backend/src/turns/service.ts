import { appendFileSync, writeFileSync } from 'node:fs';
import { and, asc, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { ACTIVE_EXEC_STATUSES, ACTIVE_TURN_STATUSES, DISPATCH_KINDS, TURN_STATUSES, TERMINAL_TURN_STATUSES, TURN_FLAVORS, type Project, type Turn } from '@factory/shared';
import { db } from '../db/client';
import { loadProject, loadTurn, patchProject, patchTurn, requireProject, requireTurn, resetProjectToIdle, resetTurnForRetry } from '../db/queries';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { eventLog } from '../events/log';
import { isFile, listSequencePlanFiles, readHead, resolveInRepo } from '../files';
import { CONTEXT_BLOCK_PERCENT } from '../gates/service';
import { changedFiles, commitAll, porcelainFiles } from '../git/ops';
import { WRAP_UP_PROMPT } from '../prompts/seeds';
import { endLaneSessionForHandoff, gaugeFor, laneSessionOf, renderSyntheticHandoff, type HandoffFacts } from '../sessions/service';
import { deriveWork, highestSequencePlanFile, nextSequencePlanFile, sequenceNumberOf } from '../workitems/parse';
import { kick } from '../runtime';
import { parse } from '../validation';

const createTurnSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(['todo', 'maintenance']).default('todo'),
  queuePosition: z.number().int().nonnegative().optional(),
  dispatch: z.enum(DISPATCH_KINDS).optional(),
  flavor: z.enum(TURN_FLAVORS).optional(),
});

const createTurnsSchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(200),
});

const patchTurnSchema = z.object({
  status: z.enum(TURN_STATUSES).optional(),
  queuePosition: z.number().int().nonnegative().optional(),
});

const createPromptTurnSchema = z.object({
  prompt: z.string().min(1).max(100_000),
  planPath: z.string().min(1).max(500).optional(),
  // Prompt-job names can exceed 120 chars; stored task names truncate to 120.
  name: z.string().min(1).max(500).optional(),
  agent: z.string().min(1).max(100).optional(),
  requireCommit: z.boolean().default(true),
  repeat: z.number().int().min(1).max(20).default(1),
  front: z.boolean().default(false),
  dispatch: z.enum(DISPATCH_KINDS).optional(),
  flavor: z.enum(TURN_FLAVORS).optional(),
});

function assertNotRunning(task: Turn) {
  const running = task.currentExecutionId
    || ACTIVE_TURN_STATUSES.includes(task.status)
    || db.select({ id: t.executions.id }).from(t.executions)
      .where(and(
        eq(t.executions.turnId, task.id),
        inArray(t.executions.status, ACTIVE_EXEC_STATUSES),
      ))
      .get();
  if (running) {
    throw new AppError(
      409,
      'task has a running execution — stop it first (Stop pauses the lane)',
      'turn_active',
    );
  }
}

function dismissTaskInterventions(turnId: string) {
  db.update(t.interventions)
    .set({ status: 'dismissed', resolvedAt: new Date() })
    .where(and(eq(t.interventions.turnId, turnId), eq(t.interventions.status, 'open')))
    .run();
}

/** Clear the project's current pointers when they name this task
 * (delete/skip path; blocked lanes also un-block to idle). */
function clearProjectCurrent(task: Turn) {
  const project = loadProject(task.projectId);
  if (project?.currentTurnId === task.id) {
    patchProject(project.id, {
      ...(project.state === 'blocked' ? { state: 'idle' as const } : {}),
      currentTurnId: null,
      currentExecutionId: null,
    });
  }
}

function wakeAfterProjectChange(projectId: string) {
  if (loadProject(projectId)?.state === 'finished') {
    patchProject(projectId, { state: 'idle' });
  }
  kick();
}

type QueueExec = Pick<typeof db, 'select' | 'insert' | 'update'>;

/** Highest queue position for a project (-1 when the queue is empty). */
export function maxQueuePosition(projectId: string, exec: QueueExec = db): number {
  const row = exec.select({ value: sql<number>`coalesce(max(${t.turns.queuePosition}), -1)` })
    .from(t.turns)
    .where(eq(t.turns.projectId, projectId))
    .get();
  return Number(row?.value ?? -1);
}

export function nextQueuePosition(projectId: string, exec: QueueExec = db): number {
  return maxQueuePosition(projectId, exec) + 1;
}

/**
 * Starting position (before ++ pre-increment) for front-of-queue inserts:
 * shift pending work back by `repeat` so new tasks take the front slots.
 */
function frontQueueStart(tx: QueueExec, projectId: string, repeat: number): number {
  const firstPending = tx.select({ pos: t.turns.queuePosition }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.status, 'pending'),
    ))
    .orderBy(asc(t.turns.queuePosition))
    .get();
  if (!firstPending) return maxQueuePosition(projectId, tx);
  tx.update(t.turns)
    .set({ queuePosition: sql`${t.turns.queuePosition} + ${repeat}` })
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.status, 'pending'),
    ))
    .run();
  return firstPending.pos - 1;
}

type QueuedTurnValues = {
  projectId: string;
  kind: Turn['kind'];
  path: string;
  queuePosition: number;
  maintenanceJobId?: string | null;
  meta?: Turn['meta'];
};

function queuedTurnRow(values: QueuedTurnValues): typeof t.turns.$inferInsert {
  return {
    id: ulid(),
    projectId: values.projectId,
    kind: values.kind,
    path: values.path,
    queuePosition: values.queuePosition,
    status: 'pending',
    ...(values.maintenanceJobId !== undefined ? { maintenanceJobId: values.maintenanceJobId } : {}),
    ...(values.meta !== undefined ? { meta: values.meta } : {}),
  };
}

export function insertQueuedTurn(
  tx: QueueExec = db,
  values: QueuedTurnValues,
): Turn {
  return tx.insert(t.turns).values(queuedTurnRow(values)).returning().all()[0] as Turn;
}

/** Bulk form of `insertQueuedTurn` (`.7` P1-10): one multi-row INSERT
 * for the repeat/createMany loops instead of one statement per row. */
export function insertQueuedTurns(
  tx: QueueExec,
  rows: QueuedTurnValues[],
): Turn[] {
  if (rows.length === 0) return [];
  return tx.insert(t.turns).values(rows.map(queuedTurnRow)).returning().all() as Turn[];
}

/** Stamp plan-file signals (progress percent, optional feedback) on a
 * queued todo so Overview can show them before the first run; absent
 * when the file is missing or carries neither items nor a marker. */
function planSignalMeta(project: Project, path: string): Turn['meta'] {
  const fullPath = resolveInRepo(project.repoPath, path);
  if (!isFile(fullPath)) return {};
  const derivation = deriveWork(readHead(fullPath, 200_000) ?? '');
  return {
    ...(derivation.percent !== undefined ? { progress: derivation.percent } : {}),
    ...(derivation.feedback !== undefined ? { feedback: derivation.feedback } : {}),
  };
}

export function createTurn(projectId: string, value: unknown) {
  const input = parse(createTurnSchema, value);
  const project = requireProject(projectId);
  const existing = db.select({ id: t.turns.id }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.path, input.path),
      notInArray(t.turns.status, TERMINAL_TURN_STATUSES),
    ))
    .get();
  if (existing) throw new AppError(409, 'turn is already queued', 'turn_exists');
  const kind = input.kind ?? 'todo';
  const meta: Turn['meta'] = {
    ...(kind === 'todo' ? planSignalMeta(project, input.path) : {}),
    ...(input.dispatch ? { dispatch: input.dispatch } : {}),
    ...(input.flavor ? { flavor: input.flavor } : {}),
  };
  const task = insertQueuedTurn(db, {
    projectId,
    kind,
    path: input.path,
    queuePosition: input.queuePosition ?? nextQueuePosition(projectId),
    ...(Object.keys(meta).length > 0 ? { meta } : {}),
  });
  wakeAfterProjectChange(projectId);
  return task;
}

export function createPromptTurn(projectId: string, value: unknown) {
  const input = parse(createPromptTurnSchema, value);
  requireProject(projectId);

  const name = (input.name?.trim() || 'One-off prompt').slice(0, 120);
  const promptPreview = input.prompt.split('\n').map((line) => line.trim())
    .find(Boolean)?.slice(0, 80);
  const created: Turn[] = [];
  db.transaction((tx) => {
    const repeat = input.repeat ?? 1;
    let position = input.front
      ? frontQueueStart(tx, projectId, repeat)
      : maxQueuePosition(projectId, tx);
    const rows: QueuedTurnValues[] = [];
    for (let index = 0; index < repeat; index += 1) {
      position += 1;
      rows.push({
        projectId,
        kind: 'maintenance',
        path: input.planPath?.trim() || name,
        queuePosition: position,
        meta: {
          promptJobName: name,
          promptOverride: input.prompt,
          promptPreview,
          requireCommit: input.requireCommit,
          ...(input.agent ? { agent: input.agent } : {}),
          ...(input.dispatch ? { dispatch: input.dispatch } : {}),
          ...(input.flavor ? { flavor: input.flavor } : {}),
        },
      });
    }
    created.push(...insertQueuedTurns(tx, rows));
  });
  wakeAfterProjectChange(projectId);
  return created;
}

export function createTurns(projectId: string, value: unknown) {
  const input = parse(createTurnsSchema, value);
  const project = requireProject(projectId);
  const activePaths = new Set(db.select({ path: t.turns.path }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      notInArray(t.turns.status, TERMINAL_TURN_STATUSES),
    ))
    .all()
    .map((row) => row.path));
  let max = maxQueuePosition(projectId);
  const created: Turn[] = [];
  const skipped: Array<{ path: string; reason: string }> = [];
  db.transaction((tx) => {
    const rows: QueuedTurnValues[] = [];
    for (const path of input.paths) {
      if (activePaths.has(path)) {
        skipped.push({ path, reason: 'already_queued' });
        continue;
      }
      activePaths.add(path);
      max += 1;
      const meta = planSignalMeta(project, path);
      rows.push({
        projectId,
        kind: 'todo',
        path,
        queuePosition: max,
        ...(Object.keys(meta).length > 0 ? { meta } : {}),
      });
    }
    created.push(...insertQueuedTurns(tx, rows));
  });
  wakeAfterProjectChange(projectId);
  return { created, skipped };
}

export function deleteTurn(id: string) {
  const task = requireTurn(id);
  assertNotRunning(task);
  dismissTaskInterventions(task.id);
  db.delete(t.turns).where(eq(t.turns.id, task.id)).run();
  clearProjectCurrent(task);
  wakeAfterProjectChange(task.projectId);
  return true;
}

export function updateTurn(id: string, value: unknown) {
  const input = parse(patchTurnSchema, value);
  const task = requireTurn(id);
  patchTurn(task.id, {
    ...(input.status ? { status: input.status } : {}),
    ...(input.queuePosition !== undefined ? { queuePosition: input.queuePosition } : {}),
  });
  wakeAfterProjectChange(task.projectId);
  return requireTurn(task.id);
}

export function retryTurn(id: string) {
  const task = requireTurn(id);
  assertNotRunning(task);
  // A retry restarts the loop: clear the counters that blocked it.
  resetTurnForRetry(task);
  const project = loadProject(task.projectId);
  if (project?.currentTurnId === task.id && ['blocked', 'error'].includes(project.state)) {
    resetProjectToIdle(project.id);
  }
  // wakeAfterProjectChange also un-finishes a finished lane, so a retried
  // task on a finished project actually runs instead of sitting pending.
  wakeAfterProjectChange(task.projectId);
  return requireTurn(task.id);
}

export function skipTurn(id: string) {
  const task = requireTurn(id);
  assertNotRunning(task);
  dismissTaskInterventions(task.id);
  patchTurn(task.id, { status: 'skipped', currentExecutionId: null });
  clearProjectCurrent(task);
  wakeAfterProjectChange(task.projectId);
  return requireTurn(task.id);
}

export function reorderTurns(input: { projectId: string; turnId: string; position: number }) {
  const queue = db.select({ id: t.turns.id, queuePosition: t.turns.queuePosition }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, input.projectId),
      eq(t.turns.status, 'pending'),
    ))
    .orderBy(asc(t.turns.queuePosition))
    .all();
  if (!queue.some((task) => task.id === input.turnId)) {
    throw new AppError(400, 'task is not pending in this queue', 'not_queued');
  }
  const current = new Map(queue.map((task) => [task.id, task.queuePosition]));
  const ids = queue.map((task) => task.id).filter((id) => id !== input.turnId);
  ids.splice(Math.min(input.position, ids.length), 0, input.turnId);
  db.transaction((tx) => {
    ids.forEach((id, position) => {
      if (current.get(id) === position) return;
      tx.update(t.turns).set({ queuePosition: position, updatedAt: new Date() })
        .where(eq(t.turns.id, id))
        .run();
    });
  });
  kick();
  return ids;
}

export { wakeAfterProjectChange };

// --- Wrap up & hand off (`.8` §2.8.1, S5) ----------------------------------

export type WrapUpResult =
  | { mode: 'agent'; turn: Turn }
  | { mode: 'synthetic'; file: string; turn: Turn };

/**
 * Queue the Fresh-seeded continue turn that follows a handoff: a
 * todo turn on the highest plan-sequence file now on disk (the file
 * the wrap-up agent wrote, or the synthetic file), dispatched Fresh
 * so it seeds a new session from the plan. Skips when an identical
 * pending turn already exists. Returns the turn, or null when the
 * session had already ended / nothing to seed.
 */
export function enqueueFreshHandoffTurn(projectId: string): Turn | null {
  const project = loadProject(projectId);
  if (!project) return null;
  const target = highestSequencePlanFile(listSequencePlanFiles(project.repoPath)) ?? 'TODO.md';
  const existing = db.select({ id: t.turns.id }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.kind, 'todo'),
      eq(t.turns.path, target),
      eq(t.turns.status, 'pending'),
    ))
    .get();
  if (existing) return loadTurn(existing.id) ?? null;
  const turn = insertQueuedTurn(db, {
    projectId,
    kind: 'todo',
    path: target,
    queuePosition: nextQueuePosition(projectId),
    meta: {
      dispatch: 'fresh',
      flavor: 'continue-plan',
      ...planSignalMeta(project, target),
    },
  });
  wakeAfterProjectChange(projectId);
  return turn;
}

/**
 * After a todo plan reaches 100% (its task completes), proceed to the
 * next plan in the `TODO<N>.md` sequence already on disk: queue it
 * Fresh/continue-plan when no turn exists for that path. Skips when a
 * turn already exists (pending: it runs next by queue order; done:
 * do not re-run a finished plan). Returns the queued turn or null.
 */
export function enqueueNextPlanTurn(projectId: string, completedPath: string): Turn | null {
  const project = loadProject(projectId);
  if (!project) return null;
  const current = sequenceNumberOf(completedPath);
  if (current === null) return null;
  const next = listSequencePlanFiles(project.repoPath)
    .map((file) => ({ file, n: sequenceNumberOf(file) }))
    .filter((candidate): candidate is { file: string; n: number } =>
      candidate.n !== null && candidate.n > current)
    .toSorted((left, right) => left.n - right.n)[0];
  if (!next) return null;
  const existing = db.select({ id: t.turns.id }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.path, next.file),
    ))
    .get();
  if (existing) return null;
  const turn = insertQueuedTurn(db, {
    projectId,
    kind: 'todo',
    path: next.file,
    queuePosition: nextQueuePosition(projectId),
    meta: {
      dispatch: 'fresh',
      flavor: 'continue-plan',
      ...planSignalMeta(project, next.file),
    },
  });
  wakeAfterProjectChange(projectId);
  return turn;
}

/** Deterministic facts for the synthetic handoff (§2.8.1). */
function syntheticHandoffFacts(project: Project): HandoffFacts {
  const session = laneSessionOf(project);
  const branchIds = (session?.branches ?? []).map((branch) => branch.sessionId);
  const since = (session?.branches ?? [])[0]?.at;
  const sinceDate = since ? new Date(since) : null;
  const rows = sinceDate && !Number.isNaN(sinceDate.getTime())
    ? db.select().from(t.executions)
      .where(and(eq(t.executions.projectId, project.id), gte(t.executions.startedAt, sinceDate)))
      .orderBy(asc(t.executions.startedAt)).all()
    : db.select().from(t.executions)
      .where(eq(t.executions.projectId, project.id))
      .orderBy(asc(t.executions.startedAt)).all();
  const inSession = branchIds.length > 0
    ? rows.filter((row) => row.opencodeSessionId && branchIds.includes(row.opencodeSessionId))
    : rows;
  const scoped = inSession.length > 0 ? inSession : rows;
  const turnPaths = new Map(
    db.select({ id: t.turns.id, path: t.turns.path }).from(t.turns)
      .where(eq(t.turns.projectId, project.id)).all()
      .map((row) => [row.id, row.path]),
  );
  const commits: string[] = [];
  for (const row of scoped) {
    for (const sha of row.meta.commits ?? []) {
      if (!commits.includes(sha)) commits.push(sha);
    }
  }
  const sequence = listSequencePlanFiles(project.repoPath);
  const currentPlan = highestSequencePlanFile(sequence) ?? 'TODO.md';
  const currentPath = resolveInRepo(project.repoPath, currentPlan);
  const derivation = deriveWork(isFile(currentPath) ? (readHead(currentPath, 200_000) ?? '') : '');
  const firstBaseSha = scoped.find((row) => row.baseSha)?.baseSha ?? null;
  return {
    endedSessionId: session?.currentSessionId ?? '(none)',
    branchCount: branchIds.length,
    turnsRun: scoped.length,
    commits,
    filesChanged: changedFiles(project.repoPath, firstBaseSha),
    dirtyFiles: porcelainFiles(project.repoPath),
    currentPlanFile: currentPlan,
    remainingItems: derivation.items.filter((item) => !item.done).map((item) => item.text),
    recentTurns: scoped.slice(-3).map((row) =>
      `${row.template}/${row.status} ${row.turnId ? (turnPaths.get(row.turnId) ?? row.turnId) : row.template}`),
  };
}

/**
 * Wrap up & hand off (`.8` §2.8.1): below the red threshold this
 * queues the agent-curated wrap-up turn (Continue dispatch,
 * flavor `wrap-up`); at ≥90% (or forced) the wrap-up turn itself
 * may not fit, so Factory writes the synthetic handoff from
 * deterministic facts, ends the session, commits the handoff file
 * (so the Fresh turn's clean-tree gate passes), and queues the
 * Fresh-seeded turn on it. The agent path ends the session and
 * queues the same Fresh turn from orchestration when the wrap-up
 * turn completes (`onAdvancing`).
 */
export function createWrapUpTurn(projectId: string, opts: { forceSynthetic?: boolean } = {}): WrapUpResult {
  const project = requireProject(projectId);
  const session = laneSessionOf(project);
  const gauge = gaugeFor(session?.contextTokens, session?.contextLimit);
  const synthetic = opts.forceSynthetic === true
    || (gauge.percent !== undefined && gauge.percent >= CONTEXT_BLOCK_PERCENT);

  if (synthetic) {
    const facts = syntheticHandoffFacts(project);
    const file = nextSequencePlanFile(listSequencePlanFiles(project.repoPath));
    const targetPath = resolveInRepo(project.repoPath, file);
    const section = renderSyntheticHandoff(facts);
    if (isFile(targetPath)) {
      appendFileSync(targetPath, `\n${section}`);
    } else {
      writeFileSync(targetPath, `# ${file.replace(/\.md$/, '')}\n\n${section}`);
    }
    try {
      commitAll(project.repoPath, `factory: synthetic handoff to ${file}`, [file]);
    } catch {
      // Identity/git failures must not lose the handoff: the file is
      // written; the Fresh turn's clean-tree gate will surface any
      // uncommitted state as its usual intervention.
    }
    endLaneSessionForHandoff(projectId);
    const turn = enqueueFreshHandoffTurn(projectId);
    if (!turn) throw new AppError(500, 'handoff file written but the Fresh turn could not be queued', 'handoff_enqueue_failed');
    eventLog.append({
      projectId,
      type: 'session.handoff',
      payload: { mode: 'synthetic', file, turnId: turn.id },
    });
    wakeAfterProjectChange(projectId);
    return { mode: 'synthetic', file, turn };
  }

  const pending = db.select().from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.status, 'pending'),
      sql`json_extract(${t.turns.meta}, '$.flavor') = 'wrap-up'`,
    ))
    .get();
  if (pending) return { mode: 'agent', turn: pending as Turn };

  const currentPlan = highestSequencePlanFile(listSequencePlanFiles(project.repoPath)) ?? 'TODO.md';
  const turn = insertQueuedTurn(db, {
    projectId,
    kind: 'maintenance',
    path: currentPlan,
    queuePosition: nextQueuePosition(projectId),
    meta: {
      promptJobName: 'Wrap up & hand off',
      promptOverride: WRAP_UP_PROMPT,
      promptPreview: 'Wrap up this session and hand off to a fresh one.',
      requireCommit: true,
      dispatch: 'continue',
      flavor: 'wrap-up',
    },
  });
  wakeAfterProjectChange(projectId);
  return { mode: 'agent', turn };
}
