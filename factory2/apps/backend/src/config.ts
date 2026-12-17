export const PORT = Number(process.env.PORT ?? 8092);
export const MODEL = process.env.FACTORY_MODEL ?? 'nvidia/nvidia/nemotron-3-ultra-550b-a55b';
export const OPENCODE_BIN = process.env.OPENCODE_BIN ?? 'opencode';
export const TIMEOUT_MS = Number(process.env.FACTORY_TIMEOUT_MS ?? 1_800_000);
export const MAX_OUTPUT = 512_000;
