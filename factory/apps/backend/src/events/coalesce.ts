import { headBytes, tailBytes } from '../files';
import { eventLog } from './log';
import { log } from '../system/logger';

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
// cap; the DB/stream copy only needs a window. Keep head AND tail: a burst
// larger than the cap in one flush window (measured 1.7MB in the B9 check)
// must not lose the end of the stream — final lines/errors are the part an
// operator watches live, and the dashboard store tail-slices anyway.
const MAX_OUTPUT_ROW_BYTES = 1_000_000;
const OUTPUT_HEAD_BYTES = 262_144;

export function flushOutput(executionId: string) {
  const buffer = buffers.get(executionId);
  if (!buffer) return;
  buffers.delete(executionId);
  clearTimeout(buffer.timer);
  let chunk = buffer.chunks.join('');
  if (Buffer.byteLength(chunk) > MAX_OUTPUT_ROW_BYTES) {
    const marker = '\n[output truncated for storage]\n';
    const tail = MAX_OUTPUT_ROW_BYTES - OUTPUT_HEAD_BYTES - Buffer.byteLength(marker);
    chunk = `${headBytes(chunk, OUTPUT_HEAD_BYTES)}${marker}${tailBytes(chunk, tail)}`;
  }
  if (chunk) {
    try {
      eventLog.append({ projectId: buffer.projectId, executionId, type: 'execution.output', payload: { chunk } });
    } catch (error) {
      // A timer-context flush must never crash the process (e.g. disk
      // full): the log file still has the output.
      log.error('failed to persist streamed output', { executionId, err: error });
    }
  }
}

export function flushAllOutput() {
  for (const executionId of buffers.keys()) flushOutput(executionId);
}
