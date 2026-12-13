/**
 * Tiny debug event bus: the engine logs gameplay events here, and the
 * developer menu subscribes to show a live scrolling log.
 */

export interface DebugEntry {
  t: number;
  msg: string;
}

type Listener = (entry: DebugEntry) => void;

const listeners = new Set<Listener>();
let buffer: DebugEntry[] = [];

export function logDebug(msg: string): void {
  const entry: DebugEntry = { t: Date.now(), msg };
  buffer = [...buffer.slice(-199), entry];
  listeners.forEach((l) => l(entry));
}

export function subscribeDebug(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getDebugLog(): DebugEntry[] {
  return buffer;
}

export function clearDebugLog(): void {
  buffer = [];
}
