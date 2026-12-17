import { ACTIVE_TURN_STATUSES, type Project, type Turn } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { ArmedButton, Badge, ctxBar, ErrorNote, MoveButtons, turnLabel } from '../../lib';
import { useMemo, useState } from 'react';

interface PlanGroup {
  path: string;
  turns: Turn[];
  status: 'pending' | 'active' | 'attention' | 'completed';
  progress?: number;
  feedback?: string;
  currentTurn?: Turn;
}

/**
 * Plan-level queue groups (R10): groups turns by plan file (path),
 * shows aggregate progress, and discloses individual turns on demand.
 * Keeps the queue simple at the plan level; turn-level actions
 * (reorder, retry, remove) live inside the disclosure.
 */
export function PlanGroups({ project, turns }: { project: Project; turns: Turn[] }) {
  const action = useAction();
  const armed = useArmed();
  const [expandedPlans, setExpandedPlans] = useState<Set<string>>(new Set());

  // Group turns by path (plan file)
  const planGroups = useMemo(() => {
    const groups = new Map<string, Turn[]>();
    for (const turn of turns) {
      if (!groups.has(turn.path)) groups.set(turn.path, []);
      groups.get(turn.path)!.push(turn);
    }

    const result: PlanGroup[] = [];
    for (const [path, groupTurns] of groups) {
      // Sort turns by queuePosition (pending) then by createdAt
      const sortedTurns = groupTurns.toSorted((a, b) => {
        if (a.status === 'pending' && b.status === 'pending') {
          return a.queuePosition - b.queuePosition;
        }
        if (a.status === 'pending') return -1;
        if (b.status === 'pending') return 1;
        return (new Date(a.createdAt ?? 0).getTime() || 0) - (new Date(b.createdAt ?? 0).getTime() || 0);
      });

      // Determine plan status from its turns
      const activeTurn = sortedTurns.find(t => ACTIVE_TURN_STATUSES.includes(t.status));
      const pendingTurns = sortedTurns.filter(t => t.status === 'pending');
      const attentionTurns = sortedTurns.filter(t =>
        ['blocked', 'failed', 'paused', 'skipped'].includes(t.status));

      let status: PlanGroup['status'] = 'completed';
      if (activeTurn) status = 'active';
      else if (pendingTurns.length > 0) status = 'pending';
      else if (attentionTurns.length > 0) status = 'attention';

      // Progress from the current/head turn (active > pending > latest completed)
      const progressTurn = activeTurn ?? pendingTurns[0] ?? sortedTurns[sortedTurns.length - 1];
      const progress = progressTurn?.meta?.progress;
      const feedback = progressTurn?.meta?.feedback;

      result.push({
        path,
        turns: sortedTurns,
        status,
        progress,
        feedback,
        currentTurn: activeTurn ?? pendingTurns[0],
      });
    }

    // Sort: active first, then pending by queuePosition, then attention, then completed
    return result.toSorted((a, b) => {
      const order = { active: 0, pending: 1, attention: 2, completed: 3 };
      if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
      // For pending, sort by first turn's queuePosition
      if (a.status === 'pending' && b.status === 'pending') {
        const aPos = a.turns.find(t => t.status === 'pending')?.queuePosition ?? 0;
        const bPos = b.turns.find(t => t.status === 'pending')?.queuePosition ?? 0;
        return aPos - bPos;
      }
      return 0;
    });
  }, [turns]);

  if (planGroups.length === 0) return null;

  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, params));
  };

  const reorderPlan = (planPath: string, newPosition: number) => {
    // Reorder all pending turns of this plan together
    const group = planGroups.find(g => g.path === planPath);
    if (!group) return;
    const pendingTurns = group.turns.filter(t => t.status === 'pending');
    if (pendingTurns.length === 0) return;
    // Move the first pending turn; others follow
    control('turn.reorder', { projectId: project.id, turnId: pendingTurns[0].id, position: newPosition });
  };

  const removePlan = (planPath: string) => {
    const group = planGroups.find(g => g.path === planPath);
    if (!group) return;
    // Remove all turns for this plan
    for (const turn of group.turns) {
      void action.run(() => call('turn.delete', { id: turn.id }));
    }
  };

  const retryTurn = (turn: Turn) => {
    control('turn.retry', { id: turn.id });
  };

  const removeTurn = (turn: Turn) => {
    void action.run(() => call('turn.delete', { id: turn.id }));
  };

  const toggleExpanded = (planPath: string) => {
    setExpandedPlans(prev => {
      const next = new Set(prev);
      if (next.has(planPath)) next.delete(planPath);
      else next.add(planPath);
      return next;
    });
  };

  const getStatusLabel = (status: PlanGroup['status']) => {
    switch (status) {
      case 'active': return 'Running';
      case 'pending': return 'Queued';
      case 'attention': return 'Needs attention';
      case 'completed': return 'Done';
    }
  };



  return (
    <div className="stack plan-groups" aria-label="Plan queue">
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
      {planGroups.map((group, groupIndex) => {
        const isExpanded = expandedPlans.has(group.path);
        const pendingTurns = group.turns.filter(t => t.status === 'pending');
        const attentionTurns = group.turns.filter(t =>
          ['blocked', 'failed', 'paused', 'skipped'].includes(t.status));
        const completedTurns = group.turns.filter(t => t.status === 'completed');

        return (
          <div className="plan-group" key={group.path}>
            <div
              className="plan-group-header"
              onClick={() => toggleExpanded(group.path)}
              style={{ cursor: 'pointer' }}
            >
              <span className="plan-group-status">
                <Badge value={group.status} label={getStatusLabel(group.status)} />
              </span>
              <span className="plan-group-path" title={group.path}>{group.path}</span>
              {group.progress !== undefined && (
                <span
                  className="plan-group-progress"
                  title={`${group.progress}% complete${group.feedback ? ` — ${group.feedback}` : ''}`}
                >
                  {ctxBar(group.progress)} {group.progress}% complete
                </span>
              )}
              {group.feedback && (
                <span className="plan-group-feedback muted small" title={group.feedback}>
                  {group.feedback.length > 50 ? group.feedback.slice(0, 50) + '…' : group.feedback}
                </span>
              )}
              <span className="plan-group-toggle muted small">
                {isExpanded ? '▼' : '▶'} {group.turns.length} turn{group.turns.length === 1 ? '' : 's'}
              </span>
              <div className="plan-group-actions">
                {group.status === 'pending' && pendingTurns.length > 0 && (
                  <MoveButtons
                    label={group.path}
                    busy={action.busy}
                    upDisabled={groupIndex <= 0}
                    downDisabled={groupIndex >= planGroups.length - 1}
                    onMove={(delta) => reorderPlan(group.path, groupIndex + delta)}
                  />
                )}
                {group.status !== 'completed' && (
                  <ArmedButton
                    armed={armed}
                    armKey={`delete-plan:${group.path}`}
                    busy={action.busy}
                    className="small-btn"
                    label="Remove plan"
                    confirmLabel="Confirm remove plan"
                    title="Remove all turns for this plan"
                    onConfirm={() => removePlan(group.path)}
                  />
                )}
              </div>
            </div>

            {isExpanded && (
              <div className="plan-group-turns stack">
                {pendingTurns.map((turn, index) => (
                  <div className="queue-item queue-item-turn" key={turn.id}>
                    <span className="queue-item-pos muted small">#{index + 1}</span>
                    <span className="turn-chip-label" title={turnLabel(turn)}>{turnLabel(turn)}</span>
                    <MoveButtons
                      label={turnLabel(turn)}
                      busy={action.busy}
                      upDisabled={index <= 0}
                      downDisabled={index >= pendingTurns.length - 1}
                      onMove={(delta) => control('turn.reorder', {
                        projectId: project.id,
                        turnId: turn.id,
                        position: index + delta,
                      })}
                    />
                    <ArmedButton
                      armed={armed}
                      armKey={`delete:${turn.id}`}
                      busy={action.busy}
                      className="small-btn"
                      label="Remove"
                      confirmLabel="Confirm remove"
                      title="Remove this turn"
                      onConfirm={() => removeTurn(turn)}
                    />
                  </div>
                ))}
                {attentionTurns.map((turn) => (
                  <div className="queue-item queue-item-turn queue-attention" key={turn.id}>
                    <Badge value={turn.status} />
                    <span className="turn-chip-label" title={turnLabel(turn)}>{turnLabel(turn)}</span>
                    {['blocked', 'failed', 'skipped'].includes(turn.status) ? (
                      <button type="button" disabled={action.busy} onClick={() => retryTurn(turn)}>Retry</button>
                    ) : null}
                    {!ACTIVE_TURN_STATUSES.includes(turn.status) && !turn.currentExecutionId ? (
                      <ArmedButton
                        armed={armed}
                        armKey={`delete:${turn.id}`}
                        busy={action.busy}
                        className="small-btn"
                        label="Remove"
                        confirmLabel="Confirm remove"
                        title="Remove this turn"
                        onConfirm={() => removeTurn(turn)}
                      />
                    ) : null}
                  </div>
                ))}
                {completedTurns.length > 0 && (
                  <details className="plan-group-completed">
                    <summary className="muted small">
                      Completed ({completedTurns.length})
                    </summary>
                    <div className="stack">
                      {completedTurns.map((turn) => (
                        <div className="queue-item queue-item-turn completed" key={turn.id}>
                          <Badge value="completed" />
                          <span className="turn-chip-label muted" title={turnLabel(turn)}>{turnLabel(turn)}</span>
                          {turn.meta.progress !== undefined && (
                            <span className="muted small">{turn.meta.progress}%</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}