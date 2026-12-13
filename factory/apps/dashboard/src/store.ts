import { create } from 'zustand';
import type { Snapshot } from '@factory/shared';

export type Connection = 'connecting' | 'connected' | 'disconnected';

interface FactoryState {
  connection: Connection;
  snapshot?: Snapshot;
  error?: string;
  outputs: Record<string, string>;
  setConnection: (connection: Connection) => void;
  setSnapshot: (snapshot: Snapshot) => void;
  setError: (error?: string) => void;
  appendOutput: (executionId: string, chunk: string) => void;
  clearOutput: (executionId: string) => void;
}

export const useFactoryStore = create<FactoryState>((set) => ({
  connection: 'connecting',
  outputs: {},
  setConnection: (connection) => set({ connection }),
  setSnapshot: (snapshot) => set({ snapshot }),
  setError: (error) => set({ error }),
  appendOutput: (executionId, chunk) => set((state) => ({
    outputs: {
      ...state.outputs,
      [executionId]: `${state.outputs[executionId] ?? ''}${chunk}`.slice(-500_000),
    },
  })),
  clearOutput: (executionId) => set((state) => {
    const outputs = { ...state.outputs };
    delete outputs[executionId];
    return { outputs };
  }),
}));
