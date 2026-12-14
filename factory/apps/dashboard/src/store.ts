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
      // Agent CLIs emit ANSI styling; a terminal <pre> shows it as garbage
      // like "[0m". Strip CSI/OSC escapes so output reads cleanly.
      [executionId]: `${state.outputs[executionId] ?? ''}${chunk}`
        .replace(/\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|\([0-9A-B])/g, '')
        .slice(-500_000),
    },
  })),
  clearOutput: (executionId) => set((state) => {
    const outputs = { ...state.outputs };
    delete outputs[executionId];
    return { outputs };
  }),
}));
