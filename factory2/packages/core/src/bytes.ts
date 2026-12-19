import { closeSync, fstatSync, openSync, readSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const OUTPUT_TRUNCATED_MARKER = '\n[output truncated]\n';

/** First `maxBytes` bytes of `text`, never splitting a code point. */
export function headBytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  let bytes = 0;
  let end = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > maxBytes) break;
    bytes += size;
    end += char.length;
  }
  return text.slice(0, end);
}

/** Last `maxBytes` bytes of `text`, never splitting a code point. */
export function tailBytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  const chars = [...text];
  let bytes = 0;
  let start = chars.length;
  for (let index = chars.length - 1; index >= 0; index -= 1) {
    const size = Buffer.byteLength(chars[index]!);
    if (bytes + size > maxBytes) break;
    bytes += size;
    start = index;
  }
  return chars.slice(start).join('');
}

/** Bounded UTF-8 read of a file's first `maxBytes` bytes; null when unreadable. */
export function readHead(path: string, maxBytes: number): string | null {
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const size = fstatSync(fd).size;
    const length = Math.min(size, Math.max(0, maxBytes));
    const buffer = Buffer.alloc(length);
    if (length > 0) readSync(fd, buffer, 0, length, 0);
    return new TextDecoder('utf-8').decode(buffer, { stream: true });
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Cap output bytes, keeping the head and tail around a truncation marker. */
export function capOutput(
  text: string,
  maxBytes: number,
  marker = OUTPUT_TRUNCATED_MARKER,
): string {
  if (maxBytes <= 0) return '';
  if (Buffer.byteLength(text) <= maxBytes) return text;
  const markerBytes = Buffer.byteLength(marker);
  if (maxBytes <= markerBytes) return headBytes(text, maxBytes);
  const headBudget = Math.floor((maxBytes - markerBytes) / 2);
  const tailBudget = maxBytes - markerBytes - headBudget;
  return `${headBytes(text, headBudget)}${marker}${tailBytes(text, tailBudget)}`;
}

/** Read entire file as UTF-8 string with byte limit; null on error. */
export function readFile(path: string, maxBytes: number): string | null {
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const size = fstatSync(fd).size;
    if (size > maxBytes) return null;
    const buffer = Buffer.alloc(size);
    if (size > 0) readSync(fd, buffer, 0, size, 0);
    return new TextDecoder('utf-8').decode(buffer);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Write string as UTF-8 file, creating parent directories. */
export function writeFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf-8');
}
