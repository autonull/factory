import { env } from '../config';

let running = true;
let paused = env.START_PAUSED;

export const systemState = {
  isRunning: () => running,
  isPaused: () => paused,
  start(pausedForSafety = false) {
    running = true;
    paused = env.START_PAUSED || pausedForSafety;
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
