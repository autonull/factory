import { env } from '../config';

let running = true;
let paused = env.START_PAUSED;

export const systemState = {
  isPaused: () => paused,
  start(pausedForSafety = false) {
    running = true;
    paused = pausedForSafety ? true : env.START_PAUSED;
  },
  pause() {
    paused = true;
  },
  resume() {
    paused = false;
  },
  stop() {
    running = false;
  },
  snapshot() {
    return { running, paused };
  },
};
