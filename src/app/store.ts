/**
 * App state: the active session (with the hand in progress). Every change is saved to the device
 * right away, so closing the app or a reload never loses a hand.
 */
import { useSyncExternalStore } from 'react';
import {
  KV_ACTIVE_SESSION,
  deleteKV,
  getKV,
  getSession,
  listHands,
  requestPersistentStorage,
  saveHandAndSession,
  saveSession,
  setKV,
} from '../storage/db';
import { finishHand, startNextHand } from './sessionOps';
import { type PlayerStats, addHand, computeStats } from './stats';
import type { Session } from './types';

export interface AppState {
  loading: boolean;
  session: Session | null;
  toast: { id: number; text: string; kind: 'error' | 'info' } | null;
  /** Bumped whenever a hand is saved, so history can refresh. */
  historyVersion: number;
  /** Player statistics from all saved hands. */
  stats: Map<string, PlayerStats>;
}

let state: AppState = { loading: true, session: null, toast: null, historyVersion: 0, stats: new Map() };
const listeners = new Set<() => void>();

function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function useApp<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state),
  );
}

export function getState(): AppState {
  return state;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let toastId = 0;
export function showToast(text: string, kind: 'error' | 'info' = 'info') {
  clearTimeout(toastTimer);
  set({ toast: { id: ++toastId, text, kind } });
  toastTimer = setTimeout(() => set({ toast: null }), kind === 'error' ? 4000 : 2500);
}

function reportSaveError(e: unknown) {
  console.error(e);
  showToast('Could not save to this device. ' + errorText(e), 'error');
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function initStore() {
  try {
    const id = await getKV<string>(KV_ACTIVE_SESSION);
    const session = id ? ((await getSession(id)) ?? null) : null;
    set({ loading: false, session: session && !session.endedAt ? session : null });
  } catch (e) {
    console.error(e);
    set({ loading: false });
    showToast('Could not open saved data: ' + errorText(e), 'error');
  }
  try {
    set({ stats: computeStats(await listHands()) });
  } catch (e) {
    console.error(e);
    showToast('Could not load player stats: ' + errorText(e), 'error');
  }
  void requestPersistentStorage();
}

/** Replace the session in memory and save it. */
export function setSession(session: Session) {
  set({ session });
  saveSession(session).catch(reportSaveError);
}

/**
 * Run a change on the active session. Errors (e.g. an illegal action) show a message and leave
 * everything as it was. Returns true if it worked.
 */
export function update(fn: (s: Session) => Session): boolean {
  const s = state.session;
  if (!s) return false;
  try {
    setSession(fn(s));
    return true;
  } catch (e) {
    showToast(errorText(e), 'error');
    return false;
  }
}

export async function startSession(session: Session) {
  set({ session });
  try {
    await saveSession(session);
    await setKV(KV_ACTIVE_SESSION, session.id);
  } catch (e) {
    reportSaveError(e);
  }
}

/** Finish the hand in progress and save it to history. Optionally deal the next one. */
export async function completeHand(dealNext: boolean): Promise<boolean> {
  const s = state.session;
  if (!s) return false;
  let result: ReturnType<typeof finishHand>;
  try {
    result = finishHand(s);
  } catch (e) {
    showToast(errorText(e), 'error');
    return false;
  }
  let next = result.session;
  if (dealNext) {
    try {
      next = startNextHand(next);
    } catch (e) {
      showToast(errorText(e), 'error');
    }
  }
  const stats = new Map(
    [...state.stats].map(([k, v]) => [k, { ...v }] as [string, PlayerStats]),
  );
  addHand(stats, result.record);
  set({ session: next, stats });
  try {
    await saveHandAndSession(result.record, next);
    set({ historyVersion: state.historyVersion + 1 });
  } catch (e) {
    reportSaveError(e);
  }
  return true;
}

export async function endSession() {
  const s = state.session;
  if (!s) return;
  const ended: Session = { ...s, current: null, endedAt: Date.now(), updatedAt: Date.now() };
  set({ session: null });
  try {
    await saveSession(ended);
    await deleteKV(KV_ACTIVE_SESSION);
  } catch (e) {
    reportSaveError(e);
  }
}

/** Reload from the device (after a backup restore or delete-all). */
export async function reloadStore() {
  set({ loading: true });
  await initStore();
  set({ historyVersion: state.historyVersion + 1 });
}
