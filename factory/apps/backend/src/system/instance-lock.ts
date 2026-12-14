import {
  existsSync, readFileSync, unlinkSync, writeFileSync,
} from 'node:fs';

export interface InstanceLock {
  release: () => void;
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// A pid alone lies: it may have been recycled by an unrelated process
// while the factory was down. Only refuse takeover for a pid that still
// looks like a factory process (same process, or a command line naming
// the backend entry point / this codebase); anything else is stale.
function pidLooksLikeFactory(pid: number): boolean {
  if (!pidAlive(pid)) return false;
  if (pid === process.pid) return true;
  try {
    const cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return cmdline.includes('main.ts') || cmdline.includes('factory');
  } catch {
    // /proc unavailable (non-Linux): assume the holder is real.
    return true;
  }
}

/**
 * One factory instance per database. Acquired before migrations/recovery so a
 * second `pnpm factory` cannot reset the first instance's in-flight work and
 * only then fail to bind the port.
 */
export function acquireInstanceLock(dbPath: string): InstanceLock {
  const lockPath = `${dbPath}.lock`;
  const payload = `${process.pid}\n${new Date().toISOString()}\n`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(lockPath, payload, { flag: 'wx' });
      return {
        release: () => {
          try {
            if (readFileSync(lockPath, 'utf8') === payload) unlinkSync(lockPath);
          } catch {
            // Already gone.
          }
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    let holderPid = Number.NaN;
    try {
      holderPid = Number.parseInt(readFileSync(lockPath, 'utf8').split('\n')[0] ?? '', 10);
    } catch {
      // Lock vanished between attempts; retry the create.
      continue;
    }
    if (pidLooksLikeFactory(holderPid)) {
      throw new Error(
        `another factory instance is already running (pid ${holderPid}) using ${dbPath}. `
        + 'Stop that instance first (Ctrl-C in its terminal). '
        + `If it is not running, delete the stale lock ${lockPath}.`,
      );
    }
    // Stale lock from a dead process: remove and retry the create once.
    try {
      unlinkSync(lockPath);
    } catch {
      if (!existsSync(lockPath)) continue;
      throw new Error(`cannot take over the factory instance lock at ${lockPath}`);
    }
  }
  throw new Error(
    `another factory instance is already running using ${dbPath}. `
    + `If it is not running, delete the stale lock ${lockPath}.`,
  );
}
