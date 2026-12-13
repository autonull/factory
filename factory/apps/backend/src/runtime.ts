let kickFn: () => void = () => {};

export function kick() {
  kickFn();
}

export function registerKick(fn: () => void) {
  kickFn = fn;
}
