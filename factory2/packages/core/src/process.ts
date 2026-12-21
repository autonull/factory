import { readdirSync, readFileSync } from 'node:fs';

/** True when `pid` exists (signal 0 succeeds, or EPERM means it exists but we can't signal it). */
function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function pidAlive(pid: number): boolean {
  return isProcessAlive(pid);
}

/** True when any process remains in the group led by `pid`. */
export function processGroupAlive(pid: number): boolean {
  return isProcessAlive(-pid);
}

/** Command line of `pid`, or null when /proc is unavailable for it. */
function procCmdline(pid: number): string | null {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
  } catch {
    return null;
  }
}

/** Signal the group led by `pid`, falling back to `pid` itself; gone is silent. */
export function killProcessGroupByPid(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // Process already gone.
    }
  }
}

/** True when `pid` or a member of its process group looks like the agent. */
export function processLooksLikeAgent(pid: number, markers: Iterable<string>): boolean {
  const wanted = new Set([...markers].filter(Boolean));
  if (wanted.size === 0) return false;
  const matches = (text: string) => [...wanted].some((marker) => text.includes(marker));
  if (matches(procCmdline(pid) ?? '')) return true;
  try {
    for (const entry of readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      let stat: string;
      try {
        stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
      } catch {
        continue;
      }
      const rest = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/);
      if (Number(rest[2]) !== pid) continue;
      if (matches(procCmdline(Number(entry)) ?? '')) return true;
    }
  } catch {
    // /proc unavailable: fall through to the leader check above.
  }
  return false;
}
