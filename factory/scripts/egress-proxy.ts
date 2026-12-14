import { createServer, request as httpRequest, type Server } from 'node:http';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import type { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  egressAllowed,
  parseEgressAllowlist,
  type EgressEntry,
} from '../apps/backend/src/system/egress';

export interface EgressProxyOptions {
  entries: readonly EgressEntry[];
  host?: string;
  port?: number;
  log?: (line: string) => void;
}

export interface EgressProxy {
  server: Server;
  host: string;
  port: number;
  close: () => Promise<void>;
}

function splitAuthority(authority: string): { host: string; port: number } | null {
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end === -1) return null;
    const host = authority.slice(1, end);
    const port = Number(authority.slice(end + 1).replace(/^:/, '') || '443');
    return Number.isInteger(port) ? { host, port } : null;
  }
  const colon = authority.lastIndexOf(':');
  const host = colon === -1 ? authority : authority.slice(0, colon);
  const port = Number(colon === -1 ? '443' : authority.slice(colon + 1));
  if (!host || !Number.isInteger(port)) return null;
  return { host, port };
}

export async function startEgressProxy(options: EgressProxyOptions): Promise<EgressProxy> {
  const entries = options.entries;
  const log = options.log ?? (() => {});
  const sockets = new Set<Duplex>();

  const deny = (socket: Duplex, target: string, status: string) => {
    log(`deny ${target}`);
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  };

  const server = createServer((request, response) => {
    let target: URL;
    try {
      target = new URL(request.url ?? '');
    } catch {
      response.writeHead(400).end('absolute URL required');
      return;
    }
    const port = Number(target.port || '80');
    const allowed = target.protocol === 'http:'
      && egressAllowed(target.hostname, port, entries);
    if (!allowed) {
      log(`deny ${request.method ?? 'GET'} ${target.hostname}:${port}`);
      response.writeHead(403).end('egress blocked');
      return;
    }

    const upstream = httpRequest({
      host: target.hostname,
      port,
      method: request.method,
      path: `${target.pathname}${target.search}`,
      headers: { ...request.headers, host: target.host },
    }, (reply) => {
      response.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(response);
    });
    upstream.on('error', () => {
      if (!response.headersSent) response.writeHead(502);
      response.end('bad gateway');
    });
    request.pipe(upstream);
  });

  server.on('connect', (request, client, head) => {
    const target = splitAuthority(request.url ?? '');
    if (!target || !egressAllowed(target.host, target.port, entries)) {
      deny(client, `CONNECT ${request.url ?? 'unknown'}`, '403 Forbidden');
      return;
    }
    log(`allow CONNECT ${target.host}:${target.port}`);
    const upstream = connect(target.port, target.host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => deny(client, `CONNECT ${request.url ?? 'unknown'}`, '502 Bad Gateway'));
    client.on('error', () => upstream.destroy());
    sockets.add(client);
    sockets.add(upstream);
    client.on('close', () => {
      sockets.delete(client);
      sockets.delete(upstream);
    });
  });

  await new Promise<void>((ready) => {
    server.listen(options.port ?? 8118, options.host ?? '127.0.0.1', ready);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('egress proxy did not bind a TCP port');
  }

  return {
    server,
    host: address.address,
    port: address.port,
    close: () => new Promise<void>((done) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => done());
    }),
  };
}

const isMain = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  let entries: ReturnType<typeof parseEgressAllowlist>;
  try {
    entries = parseEgressAllowlist(process.env.FACTORY_EGRESS_ALLOWLIST ?? '');
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  if (entries.length === 0) {
    console.error('FACTORY_EGRESS_ALLOWLIST is empty');
    process.exit(1);
  }
  const port = Number(process.env.FACTORY_EGRESS_PROXY_PORT ?? '8118');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('FACTORY_EGRESS_PROXY_PORT must be a TCP port');
    process.exit(1);
  }
  const host = process.env.FACTORY_EGRESS_PROXY_HOST ?? '127.0.0.1';
  const proxy = await startEgressProxy({
    entries,
    host,
    port,
    log: (line) => console.log(line),
  });
  console.log(`egress proxy listening on ${proxy.host}:${proxy.port}`);
  for (const entry of entries) {
    console.log(`allow ${entry.wildcard ? '*.' : ''}${entry.host}${entry.port ? `:${entry.port}` : ''}`);
  }
}
