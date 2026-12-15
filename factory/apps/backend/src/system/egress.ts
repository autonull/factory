import { isIP } from 'node:net';
import { env } from '../config';
import { errorMessage } from '../errors';

export interface EgressEntry {
  host: string;
  port: number | null;
  wildcard: boolean;
}

export interface EgressStatus {
  policy: 'open' | 'allowlist' | 'deny';
  entries: EgressEntry[];
  proxy: string;
  problems: string[];
}

const HOST_LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';
const HOST_RE = new RegExp(`^${HOST_LABEL}(?:\\.${HOST_LABEL})*$`);

function normalizeHost(value: string, wildcard: boolean): string {
  let host = value.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (host.startsWith('*.')) {
    if (wildcard) throw new Error(`redundant wildcard: ${value}`);
    return normalizeHost(host.slice(2), true);
  }
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (!host) throw new Error(`empty host: ${value}`);
  if (host.includes('/') || host.includes('?') || host.includes('#')) {
    throw new Error(`host contains a path: ${value}`);
  }
  if (host.includes(':')) {
    if (isIP(host) !== 6) throw new Error(`invalid IPv6 host: ${value}`);
  } else if (!HOST_RE.test(host)) {
    throw new Error(`invalid host: ${value}`);
  }
  return host;
}

function parsePort(value: string, raw: string): number {
  if (!/^\d+$/.test(value)) throw new Error(`invalid port: ${raw}`);
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`port out of range: ${raw}`);
  }
  return port;
}

export function parseEgressAllowlist(value: string): EgressEntry[] {
  const entries: EgressEntry[] = [];
  for (const raw of value.split(/[\s,]+/)) {
    const token = raw.trim();
    if (!token) continue;
    let hostPart = token;
    let port: number | null = null;

    if (token.startsWith('[')) {
      const end = token.indexOf(']');
      if (end === -1) throw new Error(`unterminated IPv6 host: ${raw}`);
      hostPart = token.slice(1, end);
      const rest = token.slice(end + 1);
      if (rest) {
        if (!rest.startsWith(':')) throw new Error(`invalid host: ${raw}`);
        port = parsePort(rest.slice(1), raw);
      }
    } else {
      const colon = token.lastIndexOf(':');
      if (colon !== -1 && token.indexOf(':') === colon) {
        const maybePort = token.slice(colon + 1);
        if (/^\d+$/.test(maybePort)) {
          hostPart = token.slice(0, colon);
          port = parsePort(maybePort, raw);
        }
      }
    }

    const wildcard = hostPart.startsWith('*.');
    const host = normalizeHost(hostPart, false);
    entries.push({ host, port, wildcard });
  }
  return entries;
}

export function egressAllowed(
  host: string,
  port: number,
  entries: readonly EgressEntry[],
): boolean {
  let target: string;
  try {
    target = normalizeHost(host, false);
  } catch {
    return false;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  return entries.some((entry) => {
    if (entry.port !== null && entry.port !== port) return false;
    if (entry.wildcard) return target.endsWith(`.${entry.host}`);
    return target === entry.host;
  });
}

export function redactProxy(value: string): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    const auth = url.username || url.password ? '***@' : '';
    return `${url.protocol}//${auth}${url.host}`;
  } catch {
    return '(invalid proxy URL)';
  }
}

function proxyProblem(value: string): string | null {
  if (!value) return 'FACTORY_EGRESS_PROXY is empty';
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:') return 'FACTORY_EGRESS_PROXY must use http://';
    if (!url.hostname) return 'FACTORY_EGRESS_PROXY has no host';
    if (!url.port) return 'FACTORY_EGRESS_PROXY has no port';
    return null;
  } catch {
    return 'FACTORY_EGRESS_PROXY is not a URL';
  }
}

export function egressStatus(): EgressStatus {
  const policy = env.FACTORY_EGRESS_POLICY;
  const proxy = redactProxy(env.FACTORY_EGRESS_PROXY);
  const problems: string[] = [];
  let entries: EgressEntry[] = [];

  if (policy === 'allowlist') {
    try {
      entries = parseEgressAllowlist(env.FACTORY_EGRESS_ALLOWLIST);
    } catch (error) {
      problems.push(errorMessage(error));
    }
    if (entries.length === 0 && problems.length === 0) {
      problems.push('FACTORY_EGRESS_ALLOWLIST is empty');
    }
    const proxyIssue = proxyProblem(env.FACTORY_EGRESS_PROXY);
    if (proxyIssue) problems.push(proxyIssue);
  }

  return { policy, entries, proxy, problems };
}

export function egressReady(status = egressStatus()): boolean {
  if (status.policy === 'deny') return true;
  if (status.policy === 'open') return false;
  return status.problems.length === 0 && status.entries.length > 0;
}

export function egressDetail(status = egressStatus()): string {
  if (status.policy === 'open') return 'policy=open; no host filter';
  if (status.policy === 'deny') return 'policy=deny; outbound blocked by host';
  if (status.problems.length > 0) {
    return `policy=allowlist; ${status.problems.join('; ')}`;
  }
  return `policy=allowlist; ${status.entries.length} host(s); proxy ${status.proxy}`;
}
