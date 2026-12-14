import { eventLog } from './log';

interface OutputBuffer {
  chunks: string[];
  projectId: string;
  timer: NodeJS.Timeout;
}

const buffers = new Map<string, OutputBuffer>();

export function queueOutput(projectId: string, executionId: string, chunk: string) {
  let buffer = buffers.get(executionId);
  if (!buffer) {
    buffer = {
      chunks: [],
      projectId,
      timer: setTimeout(() => flushOutput(executionId), 250),
    };
    buffers.set(executionId, buffer);
  }
  buffer.chunks.push(chunk);
}

// Per-row payload cap: rows are the unbounded-bytes path (retention caps
// rows, not bytes). The on-disk log keeps the full output within its own
// cap; the DB/stream copy only needs a window.
const MAX_OUTPUT_ROW_BYTES = 1_000_000;

export function flushOutput(executionId: string) {
  const buffer = buffers.get(executionId);
  if (!buffer) return;
  buffers.delete(executionId);
  clearTimeout(buffer.timer);
  let chunk = buffer.chunks.join('');
  if (chunk.length > MAX_OUTPUT_ROW_BYTES) {
    chunk = `${chunk.slice(0, MAX_OUTPUT_ROW_BYTES)}\n[output truncated for storage]\n`;
  }
  if (chunk) {
    try {
      eventLog.append({ projectId: buffer.projectId, executionId, type: 'execution.output', payload: { chunk } });
    } catch (error) {
      // A timer-context flush must never crash the process (e.g. disk
      // full): the log file still has the output.
      console.error({ err: error, executionId }, 'failed to persist streamed output');
    }
  }
}

export function flushAllOutput() {
  for (const executionId of buffers.keys()) flushOutput(executionId);
}
