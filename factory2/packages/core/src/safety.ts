export interface SafetyConfig {
  allowPush: boolean;
  allowClean: boolean;
  allowReset: boolean;
  token?: string;
}

export const defaultSafetyConfig: SafetyConfig = {
  allowPush: false,
  allowClean: false,
  allowReset: false,
  token: process.env.FACTORY_TOKEN,
};

export function validateAuth(token?: string, provided?: string): boolean {
  if (!token) return true;
  return token === provided;
}

export function gitShim(
  args: string[],
  repoPath: string,
  config: SafetyConfig,
): { allowed: boolean; error?: string; output?: string } {
  const command = args[0];
  if (command === 'push' && !config.allowPush) {
    return { allowed: false, error: 'git push not allowed by safety config' };
  }
  if (command === 'clean' && !config.allowClean) {
    return { allowed: false, error: 'git clean not allowed by safety config' };
  }
  if (command === 'reset' && !config.allowReset) {
    return { allowed: false, error: 'git reset not allowed by safety config' };
  }
  try {
    const output = execFileSync('git', args, {
      cwd: repoPath,
      encoding: 'utf8',
      timeout: 10_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { allowed: true, output };
  } catch (error) {
    return { allowed: false, error: String(error) };
  }
}

import { execFileSync } from 'node:child_process';

export function truncateOutput(output: string, maxBytes: number): string {
  if (Buffer.byteLength(output) <= maxBytes) return output;
  return output.slice(-maxBytes);
}

export function sanitizeForLog(input: string): string {
  return input
    .replace(/[^\x20-\x7E\n\r\t]/g, '')
    .slice(0, 10_000);
}