export interface LogWriter {
  bytes: number;
  truncated: boolean;
}

export interface LogSink {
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
  if (remaining > 0) sink.write(chunk.slice(0, remaining));
  sink.write('\n[factory: log truncated]\n');
  return { bytes: limitBytes, truncated: true };
}
