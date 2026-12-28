import type { Database } from 'better-sqlite3';
/** Mark a run as terminal, writing only the columns that differ. */
export function finalizeRun(db: Database, runId: string, fields: {
  status: string;
  sessionId?: string | null;
  error?: string | null;
  output?: string | null;
  contextTokens?: number | null;
  contextWindow?: number | null;
  endedAt: number;
}): void {
  const sets: string[] = ['status = ?'];
  const params: Array<string | number | null> = [fields.status];
  if (fields.sessionId !== undefined) { sets.push('session_id = ?'); params.push(fields.sessionId); }
  if (fields.error !== undefined) { sets.push('error = ?'); params.push(fields.error); }
  if (fields.output !== undefined) { sets.push('output = ?'); params.push(fields.output); }
  if (fields.contextTokens !== undefined) { sets.push('context_tokens = ?'); params.push(fields.contextTokens); }
  if (fields.contextWindow !== undefined) { sets.push('context_window = ?'); params.push(fields.contextWindow); }
  sets.push('ended_at = ?'); params.push(fields.endedAt);
  params.push(runId);
  db.prepare(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
}
