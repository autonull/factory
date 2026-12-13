import { timingSafeEqual } from 'node:crypto';

export function tokenFromRequest(
  url: string | undefined,
  headers: Record<string, string | string[] | undefined>,
): string {
  let queryToken = '';
  try {
    queryToken = new URL(url ?? '/', 'http://factory').searchParams.get('token') ?? '';
  } catch {
    queryToken = '';
  }
  const header = headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  const bearer = value?.startsWith('Bearer ') ? value.slice(7) : '';
  return queryToken || bearer;
}

export function authorized(
  url: string | undefined,
  headers: Record<string, string | string[] | undefined>,
  expected: string,
): boolean {
  if (!expected) return true;
  const candidate = tokenFromRequest(url, headers);
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(expected));
}
