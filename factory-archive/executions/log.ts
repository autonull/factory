import { createWriteStream, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import { paths } from '../config';
import { headBytes } from '../files';
import { log } from '../system/logger';

export interface LogWriter {
  bytes: number;
  truncated: boolean;
}

interface LogSink {
  write(chunk: string): unknown;
}

export function writeLogChunk(
  sink: LogSink,
  chunk: string,
  state: LogWriter,
  limitBytes: number,
): LogWriter {
  if (state.truncated || limitBytes <= 0) return state;
  const size = Buffer.byteLength(chunk);
  const remaining = limitBytes - state.bytes;
  if (size <= remaining) {
    sink.write(chunk);
    return { bytes: state.bytes + size, truncated: false };
  }
  if (remaining > 0) sink.write(headBytes(chunk, remaining));
  sink.write('\n[factory: log truncated]\n');
  return { bytes: limitBytes, truncated: true };
}

interface LogFile {
  path: string;
  stream: WriteStream;
}

export function openLogFile(executionId: string): LogFile {
  const path = join(paths.logs, `${executionId}.log`);
  const stream = createWriteStream(path, { flags: 'a' });
  // A full disk must not take the factory down with an unhandled stream
  // 'error' event mid-run: losing the tail of one log beats losing the
  // process (and every other lane's in-flight state).
  stream.on('error', (error) => {
    log.error('execution log stream error — output continues to dashboard only', { executionId, err: error });
  });
  return { path, stream };
}

export function endLog(stream: WriteStream): Promise<void> {
  return new Promise((resolve) => {
    if (stream.closed) resolve();
    else stream.end(resolve);
  });
}
