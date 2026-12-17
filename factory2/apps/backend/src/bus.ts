/** One outbound sink: every server push (snapshot, output, event) goes here. */
type Sink = (message: unknown) => void;

let sink: Sink = () => {};
export function setSink(next: Sink) { sink = next; }
export function emit(message: unknown) { sink(message); }
