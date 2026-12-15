import type { DispatchKind, Project, Turn } from '@factory/shared';
import { isFile, readHead, resolveInRepo } from '../files';
import { isRepoRoot, porcelainFiles } from '../git/ops';
import { gaugeFor, laneSessionOf } from '../sessions/service';
import { deriveWork, type WorkDerivation } from '../workitems/parse';

/**
 * Gate chain (`.8` §2.5 axis 3, S3).
 *
 * Gates are ordered predicates around turn dispatch/completion.
 * They decide only — `proceed | block(reason, remedy) | wait |
 * warn` — and never create work (generators do that; the
 * continue-plan generator's guardrails live here as the
 * `generatorLimits` gate + `generatorAdvance` counter below).
 * Handlers apply decisions; reasons stay stable strings so
 * interventions/UI labels keep working.
 *
 * Order (pre-dispatch): repo → todo → generator/failure limits →
 * context threshold → clean-tree-on-fresh. Paused/enabled are
 * upstream waits in the reconciler tick (never blocks);
 * provider multiplicity is the selector itself (queue-order
 * reach, §2.6) applied by prepare after these gates pass.
 */
export type GateAction = 'proceed' | 'block' | 'wait' | 'warn';

export interface GateDecision {
  gate: string;
  action: GateAction;
  reason?: string;
  remedy?: string;
  details?: Record<string, unknown>;
}

const proceed = (gate: string): GateDecision => ({ gate, action: 'proceed' });

/** §2.3 thresholds (global defaults; per-lane overrides later, §2.9). */
export const CONTEXT_WARN_PERCENT = 70;
export const CONTEXT_BLOCK_PERCENT = 90;

export interface PreDispatchContext {
  dispatch: DispatchKind;
  /** Dirty files when the caller probed (first dispatch); [] otherwise. */
  dirtyFiles: string[];
}

/** Generator counters stored on the turn (`.8` §2.7 guardrails). */
export interface GeneratorState {
  turnsThisRun: number;
  itemOrdinal?: number;
  turnsForItem: number;
}

export function generatorStateOf(task: Turn): GeneratorState {
  return task.meta.generator ?? {
    // Seed from the legacy counter so in-flight tasks keep their
    // accumulated turns across the S3 cutover.
    turnsThisRun: task.continuationCount,
    turnsForItem: task.continuationCount,
  };
}

/**
 * Advance generator counters after an incomplete turn and decide
 * whether the run may dispatch another turn. Per-item identity is
 * the derived next-item ordinal (heuristic, §2.7); with no
 * derivable item the sentinel -1 counts every incomplete turn.
 */
export function generatorAdvance(
  project: Project,
  task: Turn,
  derivation: WorkDerivation,
): { state: GeneratorState; decision: GateDecision } {
  const prior = task.meta.generator;
  const turnsThisRun = (prior?.turnsThisRun ?? task.continuationCount) + 1;
  const itemOrdinal = derivation.next?.ordinal ?? -1;
  const turnsForItem = prior?.itemOrdinal === itemOrdinal
    ? prior.turnsForItem + 1
    : 1;
  const state: GeneratorState = { turnsThisRun, itemOrdinal, turnsForItem };
  const perRun = project.config.maxTurnsPerRun;
  const perItem = project.config.maxTurnsPerItem;
  if (turnsThisRun >= perRun) {
    return {
      state,
      decision: {
        gate: 'generatorLimits', action: 'block', reason: 'generator_limit',
        remedy: `run reached maxTurnsPerRun (${perRun}) — resolve and retry, or raise the limit in Workflow settings`,
        details: { turnsThisRun, turnsForItem, itemOrdinal, maxTurnsPerRun: perRun, maxTurnsPerItem: perItem },
      },
    };
  }
  if (turnsForItem >= perItem) {
    return {
      state,
      decision: {
        gate: 'generatorLimits', action: 'block', reason: 'generator_limit',
        remedy: `item ${itemOrdinal} reached maxTurnsPerItem (${perItem}) — resolve and retry, or raise the limit in Workflow settings`,
        details: { turnsThisRun, turnsForItem, itemOrdinal, maxTurnsPerRun: perRun, maxTurnsPerItem: perItem },
      },
    };
  }
  return { state, decision: proceed('generatorLimits') };
}

/** Derive work for a todo task's plan file (bounded read, mirroring
 * completion detection's scan cap). */
export function deriveTaskWork(project: Project, task: Turn): WorkDerivation {
  const path = resolveInRepo(project.repoPath, task.path);
  const content = isFile(path) ? (readHead(path, 2_000_000) ?? '') : '';
  return deriveWork(content);
}

/** Ordered pre-dispatch gate chain. The caller applies the first
 * `block`, logs `warn`s, and proceeds past the rest. */
export function preDispatchGates(
  project: Project,
  task: Turn,
  ctx: PreDispatchContext,
): GateDecision[] {
  const decisions: GateDecision[] = [];

  decisions.push(isRepoRoot(project.repoPath)
    ? proceed('repoExists')
    : {
      gate: 'repoExists', action: 'block', reason: 'repo_missing',
      remedy: 'restore the repository path or unregister the lane',
      details: { repoPath: project.repoPath },
    });

  const todoMissing = task.kind === 'todo'
    && !isFile(resolveInRepo(project.repoPath, task.path));
  decisions.push(todoMissing
    ? { gate: 'todoExists', action: 'block', reason: 'todo_missing' }
    : proceed('todoExists'));

  // Generator + failure guardrails (backstop here; the check
  // handler blocks at increment time — this covers restart/retry
  // paths that land in preparing with exhausted counters).
  const gen = generatorStateOf(task);
  if (gen.turnsThisRun >= project.config.maxTurnsPerRun && task.meta.generator) {
    decisions.push({
      gate: 'generatorLimits', action: 'block', reason: 'generator_limit',
      remedy: `run reached maxTurnsPerRun (${project.config.maxTurnsPerRun}) — resolve and retry, or raise the limit in Workflow settings`,
      details: { turnsThisRun: gen.turnsThisRun, turnsForItem: gen.turnsForItem },
    });
  } else if (task.failureCount >= project.config.maxExecutionFailures) {
    decisions.push({
      gate: 'generatorLimits', action: 'block', reason: 'retry_limit',
      details: { failureCount: task.failureCount },
    });
  } else {
    decisions.push(proceed('generatorLimits'));
  }

  // Context threshold (§2.3): warn at ~70%, block Continue/Fork at
  // ~90% — the wrap-up prompt itself may not fit beyond that, and
  // nothing auto-switches silently. Fresh is never blocked here.
  const session = laneSessionOf(project);
  const gauge = gaugeFor(session?.contextTokens, session?.contextLimit);
  if (ctx.dispatch !== 'fresh' && gauge.percent !== undefined && gauge.percent >= CONTEXT_BLOCK_PERCENT) {
    decisions.push({
      gate: 'contextThreshold', action: 'block', reason: 'context_full',
      remedy: 'Wrap up & hand off (collect remaining work into the plan file), or queue a Fresh turn seeded from it',
      details: { percent: gauge.percent, contextTokens: gauge.contextTokens, limit: gauge.limit },
    });
  } else if (ctx.dispatch !== 'fresh' && gauge.percent !== undefined && gauge.percent >= CONTEXT_WARN_PERCENT) {
    decisions.push({
      gate: 'contextThreshold', action: 'warn', reason: 'context_warn',
      details: { percent: gauge.percent, contextTokens: gauge.contextTokens, limit: gauge.limit },
    });
  } else {
    decisions.push(proceed('contextThreshold'));
  }

  // Clean-tree gate: today's first-dispatch rule, preserved exactly
  // (§2.8.4) — a task's first dispatch (executionCount 0) requires a
  // clean tree whatever session dispatch it resolves to; internal
  // continuations/failover retries (executionCount > 0) inherit the
  // previous attempt's partial edits by design.
  const dirty = project.config.requireCleanWorktree !== false
    && task.executionCount === 0
    ? ctx.dirtyFiles
    : [];
  decisions.push(dirty.length > 0
    ? {
      gate: 'cleanTreeOnFresh', action: 'block', reason: 'dirty_worktree',
      remedy: 'commit or stash the dirty files, then retry',
      details: { dirtyFiles: dirty },
    }
    : proceed('cleanTreeOnFresh'));

  return decisions;
}

/** Review-limit guard (post-run): a changes-requested verdict at
 * the review cap blocks instead of dispatching another cycle. */
export function reviewLimitGuard(project: Project, task: Turn): GateDecision {
  if (task.meta.review?.outcome === 'changes_requested'
    && task.reviewCount >= project.config.maxReviews) {
    return {
      gate: 'reviewLimit', action: 'block', reason: 'review_limit',
      details: { reviewCount: task.reviewCount, maxReviews: project.config.maxReviews },
    };
  }
  return proceed('reviewLimit');
}

/** Verification gate predicate (post-run): policy none ⇒ never;
 * advisory skips maintenance turns. Suite satisfaction itself
 * stays in `verification/service`. */
export function needsVerification(project: Project, task: Turn): boolean {
  if (project.config.verificationPolicy === 'none') return false;
  if (project.config.verificationPolicy === 'advisory' && task.kind === 'maintenance') return false;
  return true;
}

/** Probe dirty files for the clean-tree gate (first dispatch only,
 * mirroring the pre-S3 probe cost). */
export function probeDirtyFiles(project: Project, task: Turn): string[] {
  if (project.config.requireCleanWorktree === false || task.executionCount !== 0) return [];
  return porcelainFiles(project.repoPath).slice(0, 50);
}
