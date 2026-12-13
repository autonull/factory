import { create } from 'zustand';

interface LiveState {
  outputs: Record<string, string>;
  append: (executionId: string, chunk: string) => void;
  clear: (executionId: string) => void;
}

export const useLiveStore = create<LiveState>((set) => ({
  outputs: {},
  append: (executionId, chunk) => set((state) => ({
    outputs: {
      ...state.outputs,
      [executionId]: `${state.outputs[executionId] ?? ''}${chunk}`.slice(-500_000),
    },
  })),
  clear: (executionId) => set((state) => {
    const outputs = { ...state.outputs };
    delete outputs[executionId];
    return { outputs };
  }),
}));
