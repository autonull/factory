import { useCallback, useEffect, useState, type SyntheticEvent } from 'react';
import { call, realtime } from './realtime';
import { useFactoryStore } from './store';
import { errorMessage } from './lib';

/**
 * Controlled `<details>` disclosure: starts at `autoOpen` (failure /
 * fresh-result states) until the user toggles it, then the user's
 * choice sticks across refetches. Shared by Preflight and Backups.
 */
export function useDisclosure(autoOpen: boolean) {
  const [open, setOpen] = useState<boolean>();
  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) =>
    setOpen(event.currentTarget.open);
  return { open: open ?? autoOpen, onToggle };
}

export function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.replace(/^#/, '') || '/';
}

/**
 * Current time, re-rendering on an interval. Fleet-glance views use it
 * so elapsed labels keep advancing while only execution.output events
 * stream (those do not trigger a snapshot refetch) — no server load.
 */
export function useNow(intervalMs = 20_000, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, active]);
  return now;
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    let ok = false;
    try {
      await action();
      ok = true;
    } catch (failure) {
      setError(errorMessage(failure));
    }
    // A failed snapshot refresh (e.g. a dropped socket) does not undo a
    // mutation that already applied; the hello snapshot on reconnect
    // reconciles state. Reporting it as the action's failure invites a
    // duplicate retry.
    if (ok) {
      try {
        await realtime.refresh();
      } catch {
        // Reconciled on reconnect.
      }
    }
    setBusy(false);
    return ok;
  };

  return { run, busy, error };
}

/**
 * Two-step confirm for destructive actions (house convention: armed
 * states never time out). `arm(action, key)` runs `action` only when
 * the same key is already armed — the first click arms it (and disarms
 * any other key), the second confirms and disarms. Single-button
 * components omit the key.
 */
export function useArmed() {
  const [armedKey, setArmedKey] = useState<string>();
  const isArmed = (key = '') => armedKey === key;
  const arm = (action: () => void, key = '') => {
    if (armedKey === key) {
      setArmedKey(undefined);
      action();
    } else {
      setArmedKey(key);
    }
  };
  const disarm = useCallback(() => setArmedKey(undefined), []);
  return { isArmed, arm, disarm };
}

export function useRequest<T>(
  method: string,
  params: unknown,
  enabled = true,
  keepPreviousData = false,
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const connection = useFactoryStore((state) => state.connection);
  const wantsData = enabled && connection === 'connected';
  const paramsKey = JSON.stringify(params);

  useEffect(() => {
    if (!wantsData) return;
    let live = true;
    // Params changed (e.g. lane switch): drop the previous project's data
    // instead of flashing wrong badges until the new call lands. Opt-in
    // keepPreviousData (live-tailing lists like Activity) avoids blanking
    // the rendered rows on every refetch.
    if (!keepPreviousData) setData(undefined);
    setError(undefined);
    setLoading(true);
    void call<T>(method, params)
      .then((value) => {
        if (live) {
          setData(value);
          setError(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (live) setError(errorMessage(failure));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [method, paramsKey, wantsData, keepPreviousData]);

  return { data, error, loading };
}
