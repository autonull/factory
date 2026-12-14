import { create } from 'zustand';
import type { Snapshot } from '@factory/shared';

export type Connection = 'connecting' | 'connected' | 'disconnected';

interface FactoryState {
  connection: Connection;
  snapshot?: Snapshot;
  error?: string;
  authFailed: boolean;
  outputs: Record<string, string>;
  setConnection: (connection: Connection) => void;
  setSnapshot: (snapshot: Snapshot) => void;
  setError: (error?: string) => void;
  setAuthFailed: (failed: boolean) => void;
  appendOutput: (executionId: string, chunk: string) => void;
  clearOutput: (executionId: string) => void;
}

export const useFactoryStore = create<FactoryState>((set) => ({
  connection: 'connecting',
  authFailed: false,
  outputs: {},
  setConnection: (connection) => set({ connection }),
  setSnapshot: (snapshot) => set({ snapshot }),
  setError: (error) => set({ error }),
  setAuthFailed: (failed) => set({ authFailed: failed }),
  appendOutput: (executionId, chunk) => set((state) => {
    // Agent CLIs emit ANSI styling; a terminal <pre> shows it as garbage
    // like "[0m". Strip escapes from the chunk only — re-stripping the
    // whole retained buffer per chunk makes long verbose runs O(n²).
    const clean = chunk.replace(/\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|\([0-9A-B])/g, '');
    const text = `${state.outputs[executionId] ?? ''}${clean}`.slice(-500_000);
    const outputs = { ...state.outputs, [executionId]: text };
    // Bound memory on a long-lived dashboard: keep the newest few
    // executions' buffers; older ones re-hydrate from execution.output
    // when picked again. (Insertion order = oldest first.)
    const ids = Object.keys(outputs);
    for (const stale of ids.slice(0, Math.max(0, ids.length - 12))) {
      if (stale !== executionId) delete outputs[stale];
    }
    return { outputs };
  }),
  clearOutput: (executionId) => set((state) => {
    const outputs = { ...state.outputs };
    delete outputs[executionId];
    return { outputs };
  }),
}));
