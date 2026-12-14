import { createServer, request as httpRequest, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { egressAllowed, parseEgressAllowlist } from '../apps/backend/src/system/egress';
import { startEgressProxy, type EgressProxy } from '../scripts/egress-proxy';

const closers: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (closers.length > 0) await closers.pop()?.();
});

async function listen(server: Server) {
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  closers.push(() => new Promise<void>((done) => server.close(() => done())));
  return (server.address() as AddressInfo).port;
}

describe('egress allowlist', () => {
  it('parses hosts, wildcards, ports, and IPv6', () => {
    const entries = parseEgressAllowlist(
      'API.example.com, *.openai.com:443, [::1]:8443, 10.0.0.1',
    );
    expect(entries).toEqual([
      { host: 'api.example.com', port: null, wildcard: false },
      { host: 'openai.com', port: 443, wildcard: true },
      { host: '::1', port: 8443, wildcard: false },
      { host: '10.0.0.1', port: null, wildcard: false },
    ]);
  });

  it('rejects invalid hosts and ports', () => {
    expect(() => parseEgressAllowlist('example.com:0')).toThrow();
    expect(() => parseEgressAllowlist('example.com:70000')).toThrow();
    expect(() => parseEgressAllowlist('-bad.example')).toThrow();
    expect(() => parseEgressAllowlist('example..com')).toThrow();
    expect(() => parseEgressAllowlist('example.com/path')).toThrow();
    expect(() => parseEgressAllowlist('[::1')).toThrow();
  });

  it('matches exact hosts, subdomains, and ports', () => {
    const entries = parseEgressAllowlist('api.example.com, *.openai.com:443, 10.0.0.1:8443');
    expect(egressAllowed('api.example.com', 443, entries)).toBe(true);
    expect(egressAllowed('openai.com', 443, entries)).toBe(false);
    expect(egressAllowed('api.openai.com', 443, entries)).toBe(true);
    expect(egressAllowed('api.openai.com', 80, entries)).toBe(false);
    expect(egressAllowed('10.0.0.1', 8443, entries)).toBe(true);
    expect(egressAllowed('10.0.0.1', 80, entries)).toBe(false);
    expect(egressAllowed('[::1]', 8443, parseEgressAllowlist('[::1]:8443'))).toBe(true);
    expect(egressAllowed('github.com', 443, entries)).toBe(false);
    expect(egressAllowed('api.example.com', 0, entries)).toBe(false);
  });
});

describe('egress proxy', () => {
  it('forwards an allowlisted request and denies the rest', async () => {
    const upstream = createServer((_request, response) => response.end('ok'));
    const upstreamPort = await listen(upstream);
    const proxy: EgressProxy = await startEgressProxy({
      entries: parseEgressAllowlist(`127.0.0.1:${upstreamPort}`),
    });
    closers.push(() => proxy.close());

    const body = await new Promise<string>((resolve, reject) => {
      const request = httpRequest({
        host: proxy.host,
        port: proxy.port,
        method: 'GET',
        path: `http://127.0.0.1:${upstreamPort}/`,
      }, (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => { text += chunk; });
        response.on('end', () => resolve(text));
      });
      request.on('error', reject);
      request.end();
    });
    expect(body).toBe('ok');

    const blocked = await new Promise<number>((resolve, reject) => {
      const request = httpRequest({
        host: proxy.host,
        port: proxy.port,
        method: 'GET',
        path: 'http://github.example/',
      }, (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      request.on('error', reject);
      request.end();
    });
    expect(blocked).toBe(403);

    const tunnel = await new Promise<string>((resolve, reject) => {
      const socket = connect(proxy.port, proxy.host, () => {
        socket.write('CONNECT github.example:443 HTTP/1.1\r\nHost: github.example:443\r\n\r\n');
      });
      socket.once('data', (chunk) => {
        socket.destroy();
        resolve(chunk.toString());
      });
      socket.on('error', reject);
    });
    expect(tunnel).toContain('403 Forbidden');
  });
});
