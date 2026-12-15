export interface QuickNotice {
  text: string;
  tone: 'error' | 'info';
}

/**
 * Wording for the notice after a quick prompt is queued at the front
 * (run-now semantics, P1-1): the prompt IS queued in every branch, so
 * each text says so first — inviting a re-click would queue a duplicate.
 * Returns undefined when the run simply started (nothing to say).
 */
export function quickNoticeFor(name: string, opts: {
  laneOff?: boolean;
  resumedSystem?: boolean;
  blocked?: boolean;
  failureMessage?: string;
}): QuickNotice | undefined {
  const queued = `“${name}” is queued at the front`;
  if (opts.failureMessage !== undefined) {
    const resumedNote = opts.resumedSystem ? ' The system was resumed.' : '';
    return {
      tone: 'error',
      text: opts.blocked
        ? `${queued}, but this lane is blocked: ${opts.failureMessage} Resolve the open intervention and it will run — do not click the quick prompt again.${resumedNote}`
        : `${queued}, but starting it failed: ${opts.failureMessage} Fix the cause, then press Start — do not click the quick prompt again.${resumedNote}`,
    };
  }
  if (opts.laneOff) {
    return {
      tone: 'error',
      text: `${queued} — but this lane is off (⏻), so it will not run until you turn the lane on and press Start.${opts.resumedSystem ? ' System resumed.' : ''}`,
    };
  }
  if (opts.resumedSystem) {
    return { tone: 'info', text: `${queued} — system resumed to run it now.` };
  }
  return undefined;
}
