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

export function flushOutput(executionId: string) {
  const buffer = buffers.get(executionId);
  if (!buffer) return;
  buffers.delete(executionId);
  clearTimeout(buffer.timer);
  const chunk = buffer.chunks.join('');
  if (chunk) {
    eventLog.append({ projectId: buffer.projectId, executionId, type: 'execution.output', payload: { chunk } });
  }
}

export function flushAllOutput() {
  for (const executionId of buffers.keys()) flushOutput(executionId);
}
