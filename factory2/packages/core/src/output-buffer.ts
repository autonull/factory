import type { FactoryConfig } from './config.js';
import { capOutput } from './bytes.js';
import type { Database } from 'better-sqlite3';

const OUTPUT_FLUSH_MS = 1_000;

export interface OutputBuffer {
  get(runId: string): string;
  append(runId: string, text: string, runningRunId: string | null, config: FactoryConfig): void;
  flush(runId: string, db: Database, config: FactoryConfig): void;
  cancelFlush(runId: string): void;
  scheduleFlush(runId: string, flushFn: () => void): void;
  remove(runId: string): void;
  getStats(runId: string): { messages: number; bytes: number } | undefined;
  clear(): void;
}

export function createOutputBuffer(): OutputBuffer {
  const outputs = new Map<string, string>();
  const outputStats = new Map<string, { messages: number; bytes: number }>();
  const outputFlushTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function get(runId: string): string {
    return outputs.get(runId) ?? '';
  }

  function append(runId: string, text: string, runningRunId: string | null, config: FactoryConfig): void {
    if (runId !== runningRunId) return;
    const next = get(runId) + text;
    outputs.set(runId, capOutput(next, config.maxOutput));
    // Note: scheduleFlush must be called with a flush function by the caller
    const stats = outputStats.get(runId) ?? { messages: 0, bytes: 0 };
    stats.messages += 1;
    stats.bytes += Buffer.byteLength(text, 'utf8');
    outputStats.set(runId, stats);
  }

  function cancelFlush(runId: string): void {
    const timer = outputFlushTimers.get(runId);
    if (timer) clearTimeout(timer);
    outputFlushTimers.delete(runId);
  }

  function flush(runId: string, db: Database, config: FactoryConfig): void {
    cancelFlush(runId);
    const text = outputs.get(runId);
    if (text === undefined) return;
    try {
      db.prepare("UPDATE runs SET output = ? WHERE id = ? AND status = 'running'")
        .run(capOutput(text, config.maxOutput), runId);
    } catch {
      // Optional: log warning
    }
  }

  function scheduleFlush(runId: string, flushFn: () => void): void {
    if (outputFlushTimers.has(runId)) return;
    const timer = setTimeout(() => {
      outputFlushTimers.delete(runId);
      flushFn();
    }, OUTPUT_FLUSH_MS);
    timer.unref();
    outputFlushTimers.set(runId, timer);
  }

  function remove(runId: string): void {
    cancelFlush(runId);
    outputs.delete(runId);
    outputStats.delete(runId);
  }

  function getStats(runId: string): { messages: number; bytes: number } | undefined {
    return outputStats.get(runId);
  }

  function clear(): void {
    for (const timer of outputFlushTimers.values()) clearTimeout(timer);
    outputFlushTimers.clear();
    outputs.clear();
    outputStats.clear();
  }

  return { get, append, flush, cancelFlush, scheduleFlush, remove, getStats, clear };
}