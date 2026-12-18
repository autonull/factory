/**
 * Shared daily-timer lifecycle for the backup/retention loops: an
 * unref'd interval whose callback failures (sync throws and promise
 * rejections alike) route to `onError` instead of ever crashing the
 * unattended server. Returns a handle; `stop` clears the interval.
 */
export interface DailyTimer {
  stop: () => void;
}
/** Race a promise against an unref'd timeout; true when the promise settled first. */
export async function raceWithTimeout(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const settled = await Promise.race([
    promise.then(() => true, () => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
      timer.unref();
    }),
  ]);
  if (timer) clearTimeout(timer);
  return settled;
}

export function startTimer(
  intervalMs: number,
  run: () => void | Promise<unknown>,
  onError: (error: unknown) => void,
): DailyTimer {
  const timer = setInterval(() => {
    try {
      const result = run();
      if (result instanceof Promise) result.catch(onError);
    } catch (error) {
      onError(error);
    }
  }, intervalMs);
  timer.unref();
  return {
    stop: () => {
      clearInterval(timer);
    },
  };
}
