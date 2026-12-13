let running = true;
let paused = false;

export const systemState = {
  isRunning: () => running,
  isPaused: () => paused,
  start() {
    running = true;
    paused = false;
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
