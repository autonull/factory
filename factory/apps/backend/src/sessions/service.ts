import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DispatchKind, LaneSession, Project } from '@factory/shared';
import { env } from '../config';
import { loadProject, patchProject } from '../db/queries';

/**
 * Lane session thread (`.8` §2.5 axis 1, S2).
 *
 * One lane (project) owns a current OpenCode session thread. Every
 * execution resolves its dispatch here at start time — the lane
 * pointer may have moved between queueing and running, and thread
 * linearity means the decision belongs to dispatch, not creation.
 * The resolved dispatch + captured sessionID are recorded back here
 * at finish (`recordExecutionSession`); executions themselves carry
 * the per-turn refs (`meta.dispatch/requestedSessionId`).
 */
export interface ResolvedDispatch {
  dispatch: DispatchKind;
  /** Session to pass to `-s` (continue/fork only). */
  sessionId?: string;
  reason: string;
}

export function laneSessionOf(project: Pick<Project, 'meta'>): LaneSession | undefined {
  return project.meta.session;
}

/**
 * Dispatch resolution (§2.1/§2.7):
 * - explicit Fresh ⇒ Fresh; explicit Fork ⇒ fork of current (Fresh
 *   when there is nothing to fork).
 * - Continue (explicit or the default once a session exists) ⇒
 *   Continue — unless model-change is globally off AND the selected
 *   model differs from the session's last model ⇒ Fork (context
 *   carried, gauge re-bases when the fork records).
 * - No current session ⇒ Fresh whatever was asked for.
 */
export function resolveDispatch(args: {
  requested?: DispatchKind | null;
  session?: LaneSession | null;
  modelIdentifier: string;
  allowModelChangeInSession: boolean;
}): ResolvedDispatch {
  const current = args.session?.currentSessionId || undefined;
  const { requested } = args;
  if (requested === 'fresh') return { dispatch: 'fresh', reason: 'requested_fresh' };
  if (requested === 'fork') {
    return current
      ? { dispatch: 'fork', sessionId: current, reason: 'requested_fork' }
      : { dispatch: 'fresh', reason: 'fork_without_session' };
  }
  if (!current) return { dispatch: 'fresh', reason: 'no_session' };
  const lastModel = args.session?.lastModelIdentifier;
  if (!args.allowModelChangeInSession && lastModel && lastModel !== args.modelIdentifier) {
    return { dispatch: 'fork', sessionId: current, reason: 'model_change_fork' };
  }
  return {
    dispatch: 'continue',
    sessionId: current,
    reason: requested === 'continue' ? 'requested_continue' : 'default_continue',
  };
}

export interface Gauge {
  contextTokens?: number;
  limit?: number;
  /** Percent of limit occupied, when both are known. */
  percent?: number;
}

/** Latest-step occupancy vs the model's window (§2.3). Unknown
 * limit ⇒ absolute tokens only, never a fabricated percent. */
export function gaugeFor(contextTokens?: number, limit?: number): Gauge {
  return {
    ...(contextTokens !== undefined ? { contextTokens } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(contextTokens !== undefined && limit
      ? { percent: Math.round((contextTokens / limit) * 1000) / 10 }
      : {}),
  };
}

// --- models.dev limit lookup -------------------------------------------
// The catalog cache OpenCode itself maintains (`~/.cache/opencode/
// models.json`): provider → models → limit.context. Parsed lazily and
// cached by (path, mtime); a missing/unreadable catalog simply yields
// "unknown limit" — the gauge falls back to absolute tokens (§2.3).
type Catalog = Record<string, { models?: Record<string, { limit?: { context?: unknown } }> }>;

export function modelsDevCachePath(explicit?: string): string {
  if (explicit) return explicit;
  if (env.FACTORY_MODELS_DEV_CACHE) return env.FACTORY_MODELS_DEV_CACHE;
  const cacheHome = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(cacheHome, 'opencode', 'models.json');
}

const catalogCache = new Map<string, { mtimeMs: number; data: Catalog | null }>();

function loadCatalog(path: string): Catalog | null {
  let mtimeMs = 0;
  try {
    mtimeMs = statSync(path).mtimeMs;
  } catch {
    return null;
  }
  const cached = catalogCache.get(path);
  if (cached && cached.mtimeMs === mtimeMs) return cached.data;
  let data: Catalog | null = null;
  try {
    data = JSON.parse(readFileSync(path, 'utf8')) as Catalog;
  } catch {
    data = null;
  }
  catalogCache.set(path, { mtimeMs, data });
  return data;
}

/** `limit.context` for a `provider/model` identifier, when catalogued. */
export function contextLimitFor(identifier: string, cachePath?: string): number | undefined {
  const path = modelsDevCachePath(cachePath);
  if (!existsSync(path)) return undefined;
  const catalog = loadCatalog(path);
  if (!catalog) return undefined;
  const slash = identifier.indexOf('/');
  const provider = slash === -1 ? 'opencode' : identifier.slice(0, slash);
  const model = slash === -1 ? identifier : identifier.slice(slash + 1);
  const limit = catalog[provider]?.models?.[model]?.limit?.context;
  return typeof limit === 'number' && limit > 0 ? limit : undefined;
}

// --- recording ----------------------------------------------------------

export interface SessionRecord {
  dispatch: DispatchKind;
  sessionID?: string;
  requestedSessionId?: string;
  modelIdentifier: string;
  contextTokens?: number;
  /** Resolved at record time when the caller doesn't pin one (tests). */
  contextLimit?: number;
}

const MAX_BRANCHES = 20;

/** Pure lane-session transition for one finished execution. */
export function nextLaneSession(
  current: LaneSession | undefined,
  record: SessionRecord,
  now = new Date().toISOString(),
): LaneSession | undefined {
  if (!record.sessionID) return current;
  const branches = [...(current?.branches ?? [])];
  const known = branches.some((branch) => branch.sessionId === record.sessionID);
  if (!known) {
    branches.push({
      sessionId: record.sessionID,
      ...(record.dispatch === 'fork' && record.requestedSessionId
        ? { parentSessionId: record.requestedSessionId }
        : {}),
      modelIdentifier: record.modelIdentifier,
      at: now,
    });
  }
  const keptBranches = branches.slice(-MAX_BRANCHES);
  const gauge = record.dispatch === 'fork'
    ? {}
    : {
        ...(record.contextTokens !== undefined ? { contextTokens: record.contextTokens } : {}),
        ...(record.contextLimit !== undefined ? { contextLimit: record.contextLimit } : {}),
      };
  if (record.dispatch === 'fork') {
    // A fork never re-points the lane (§2.7); it is listed as a branch.
    return { ...current, branches: keptBranches, updatedAt: now };
  }
  return {
    ...current,
    ...gauge,
    currentSessionId: record.sessionID,
    branchId: record.dispatch === 'fresh' ? record.sessionID : (current?.branchId ?? record.sessionID),
    lastModelIdentifier: record.modelIdentifier,
    branches: keptBranches,
    updatedAt: now,
  };
}

/** Stamp a finished execution's session onto the lane pointer. */
export function recordExecutionSession(projectId: string, record: SessionRecord): void {
  if (!record.sessionID) return;
  const project = loadProject(projectId);
  if (!project) return;
  const withLimit: SessionRecord = record.dispatch === 'fork' || record.contextLimit !== undefined
    ? record
    : { ...record, contextLimit: contextLimitFor(record.modelIdentifier) };
  const session = nextLaneSession(project.meta.session, withLimit);
  if (session) {
    patchProject(projectId, { meta: { ...project.meta, session } });
  }
}

/** Clear the current pointer (repo-path move / unregister). With
 * `orphan`, the cleared id is kept visible for re-pointing (§2.8.3). */
export function clearLaneSession(projectId: string, opts: { orphan?: boolean } = {}): void {
  const project = loadProject(projectId);
  if (!project?.meta.session?.currentSessionId) return;
  const orphanedSessionId = project.meta.session.currentSessionId;
  const { currentSessionId: _cleared, ...rest } = project.meta.session;
  patchProject(projectId, {
    meta: {
      ...project.meta,
      session: {
        ...rest,
        ...(opts.orphan ? { orphanedSessionId, orphanedAt: new Date().toISOString() } : {}),
      },
    },
  });
}

/** Pure handoff transition (`.8` S5): the lane session ends — current
 * pointer + gauge cleared, branch history kept for the record and
 * for adoption. The next Fresh turn becomes current on completion
 * via `recordExecutionSession`. */
export function sessionAfterHandoff(
  current: LaneSession | undefined,
  now = new Date().toISOString(),
): LaneSession {
  const {
    currentSessionId: _current, branchId: _branch,
    contextTokens: _tokens, contextLimit: _limit,
    lastModelIdentifier: _model, ...rest
  } = current ?? {};
  return { ...rest, updatedAt: now };
}

/** End the lane session after a wrap-up (agent turn completed or
 * synthetic handoff written). */
export function endLaneSessionForHandoff(projectId: string): void {
  const project = loadProject(projectId);
  if (!project?.meta.session?.currentSessionId) return;
  const session = sessionAfterHandoff(project.meta.session);
  patchProject(projectId, { meta: { ...project.meta, session } });
}

export interface HandoffFacts {
  endedSessionId: string;
  branchCount: number;
  turnsRun: number;
  /** Commit shas recorded by the session's executions, in order. */
  commits: string[];
  filesChanged: string[];
  dirtyFiles: string[];
  currentPlanFile: string;
  /** Unchecked checkbox texts carried over from the current plan. */
  remainingItems: string[];
  /** Recent turn one-liners (`template/status label`). */
  recentTurns: string[];
}

/** Factory-synthetic handoff section (`.8` §2.8.1): deterministic
 * facts only — written when the session is too full for an
 * agent-curated wrap-up turn to fit. No model call. */
export function renderSyntheticHandoff(facts: HandoffFacts, now = new Date().toISOString()): string {
  const list = (items: string[]) => (items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- none recorded');
  return [
    `## Handoff — ${now}`,
    '',
    'Written by Factory (synthetic handoff: session context nearly full, no model call). A fresh session continues from this file.',
    '',
    '### Session facts',
    `- Ended session: ${facts.endedSessionId} (${facts.branchCount} branch${facts.branchCount === 1 ? '' : 'es'})`,
    `- Turns run in session: ${facts.turnsRun}`,
    `- Commits: ${facts.commits.length > 0 ? facts.commits.join(', ') : 'none recorded'}`,
    `- Files changed: ${facts.filesChanged.length > 0 ? facts.filesChanged.join(', ') : 'none recorded'}`,
    `- Dirty working tree: ${facts.dirtyFiles.length > 0 ? facts.dirtyFiles.join(', ') : 'clean'}`,
    '',
    `### Remaining work (carried from ${facts.currentPlanFile})`,
    facts.remainingItems.length > 0
      ? facts.remainingItems.map((item) => `- [ ] ${item}`).join('\n')
      : '- (no unchecked items were recorded — re-check the plan file above)',
    '',
    '### Recent turns',
    list(facts.recentTurns),
    '',
  ].join('\n');
}

/** Pure adoption transition (§2.7 external adoption + branch switching,
 * S4 Session disclosure): re-point the lane at `sessionId`. The gauge
 * is cleared — occupancy of an adopted/foreign thread is unknown until
 * its next turn records a reading. */
export function sessionAfterAdoption(
  current: LaneSession | undefined,
  sessionId: string,
  now = new Date().toISOString(),
): LaneSession {
  const branches = [...(current?.branches ?? [])];
  if (!branches.some((branch) => branch.sessionId === sessionId)) {
    branches.push({ sessionId, at: now });
  }
  const {
    orphanedSessionId: _orphan, orphanedAt: _orphanAt,
    contextTokens: _tokens, contextLimit: _limit, ...rest
  } = current ?? {};
  return {
    ...rest,
    currentSessionId: sessionId,
    branchId: sessionId,
    ...(current?.lastModelIdentifier ? { lastModelIdentifier: current.lastModelIdentifier } : {}),
    branches: branches.slice(-MAX_BRANCHES),
    updatedAt: now,
  };
}

/** Adopt an existing session id as the lane's current thread (branch
 * switch or external adoption). Existence is re-checked at dispatch
 * (§2.8.3 guard) — adopting a gone session surfaces `session_missing`
 * with its remedy instead of failing silently here. */
export function adoptLaneSession(projectId: string, sessionId: string): void {
  const project = loadProject(projectId);
  if (!project) return;
  const session = sessionAfterAdoption(project.meta.session, sessionId);
  patchProject(projectId, { meta: { ...project.meta, session } });
}

/** Pure repo-move transition used by project registration (§2.8.3):
 * the session lived in the old repo's store, so it stops being the
 * current pointer and is surfaced as orphaned instead. */
export function sessionAfterRepoMove(
  session: LaneSession | undefined,
  moved: boolean,
  now = new Date().toISOString(),
): LaneSession | undefined {
  if (!moved || !session?.currentSessionId) return session;
  const { currentSessionId: _cleared, branchId: _branch, ...rest } = session;
  return { ...rest, orphanedSessionId: session.currentSessionId, orphanedAt: now };
}
