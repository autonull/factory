import { existsSync, readFileSync } from 'node:fs';
import { env } from '../config';
import { egressDetail, egressReady, egressStatus } from './egress';

export interface SecurityCheck {
  name: string;
  ok: boolean;
  detail: string;
}

function inContainer() {
  if (env.FACTORY_CONTAINER) return true;
  if (existsSync('/.dockerenv')) return true;
  try {
    return readFileSync('/proc/1/cgroup', 'utf8').includes('docker');
  } catch {
    return false;
  }
}

function secretNames() {
  return Object.keys(process.env).filter((key) => (
    key !== 'FACTORY_TOKEN'
    && /(_API_KEY|_TOKEN|_SECRET|PASSWORD)$/.test(key)
  ));
}

export function securitySnapshot(): SecurityCheck[] {
  const uid = process.getuid?.();
  const container = inContainer();
  const secrets = secretNames();
  const egress = egressStatus();
  return [
    {
      name: 'non-root user',
      ok: uid === undefined || uid !== 0,
      detail: uid === undefined ? 'uid unavailable' : `uid ${uid}`,
    },
    {
      name: 'container',
      ok: container,
      detail: container ? 'container marker detected' : 'host process',
    },
    {
      name: 'egress',
      ok: egressReady(egress),
      detail: egressDetail(egress),
    },
    {
      name: 'secrets',
      ok: secrets.length === 0,
      detail: secrets.length === 0 ? 'none detected' : secrets.join(', '),
    },
  ];
}
