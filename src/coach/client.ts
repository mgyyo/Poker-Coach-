/** Runs the coach's simulations in a background worker so the screen never freezes. */
import { type CoachRequest, type CoachResult, analyze } from './analyze';

let worker: Worker | null | undefined;
let nextId = 1;
const pending = new Map<number, (r: CoachResult) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./coach.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<CoachResult>) => {
      const done = pending.get(e.data.id);
      pending.delete(e.data.id);
      done?.(e.data);
    };
    worker.onerror = () => {
      // Fall back to working on the main thread.
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

export function requestAnalysis(req: Omit<CoachRequest, 'id'>): Promise<CoachResult> {
  const id = nextId++;
  const w = typeof Worker !== 'undefined' ? getWorker() : null;
  if (!w) return new Promise((res) => setTimeout(() => res(analyze({ ...req, id })), 0));
  return new Promise((res) => {
    pending.set(id, res);
    w.postMessage({ ...req, id });
  });
}
