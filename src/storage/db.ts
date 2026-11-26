/**
 * Everything is stored on this device in IndexedDB. Nothing is sent anywhere.
 */
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type { HandRecord, Session } from '../app/types';

interface PokerDB extends DBSchema {
  sessions: { key: string; value: Session };
  hands: { key: string; value: HandRecord; indexes: { bySession: string; byEnded: number } };
  kv: { key: string; value: unknown };
}

export const DB_NAME = 'poker-coach';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<PokerDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<PokerDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PokerDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore('sessions', { keyPath: 'id' });
        const hands = db.createObjectStore('hands', { keyPath: 'id' });
        hands.createIndex('bySession', 'sessionId');
        hands.createIndex('byEnded', 'endedAt');
        db.createObjectStore('kv');
      },
    });
  }
  return dbPromise;
}

/** For tests: close the connection so the next call opens a fresh one. */
export async function closeDB() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

// Settings keys.
export const KV_ACTIVE_SESSION = 'activeSessionId';
/** Kept on this device only and never put in backups. */
export const KV_API_KEY = 'anthropicApiKey';
export const SECRET_KV_KEYS = [KV_API_KEY];

export async function saveSession(s: Session) {
  await (await getDB()).put('sessions', s);
}

export async function getSession(id: string): Promise<Session | undefined> {
  return (await getDB()).get('sessions', id);
}

export async function listSessions(): Promise<Session[]> {
  const all = await (await getDB()).getAll('sessions');
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveHand(h: HandRecord) {
  await (await getDB()).put('hands', h);
}

/** Saves the finished hand and the updated session together. */
export async function saveHandAndSession(h: HandRecord, s: Session) {
  const db = await getDB();
  const tx = db.transaction(['hands', 'sessions'], 'readwrite');
  await Promise.all([tx.objectStore('hands').put(h), tx.objectStore('sessions').put(s), tx.done]);
}

/** Newest first. */
export async function listHands(sessionId?: string): Promise<HandRecord[]> {
  const db = await getDB();
  const all = sessionId
    ? await db.getAllFromIndex('hands', 'bySession', sessionId)
    : await db.getAll('hands');
  return all.sort((a, b) => b.endedAt - a.endedAt);
}

export async function deleteHand(id: string) {
  await (await getDB()).delete('hands', id);
}

export async function getKV<T = unknown>(key: string): Promise<T | undefined> {
  return (await (await getDB()).get('kv', key)) as T | undefined;
}

export async function setKV(key: string, value: unknown) {
  await (await getDB()).put('kv', value, key);
}

export async function deleteKV(key: string) {
  await (await getDB()).delete('kv', key);
}

export async function allKV(): Promise<Record<string, unknown>> {
  const db = await getDB();
  const keys = await db.getAllKeys('kv');
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = await db.get('kv', k);
  return out;
}

/** Delete every session, hand and setting (including the API key). */
export async function clearAll() {
  const db = await getDB();
  const tx = db.transaction(['sessions', 'hands', 'kv'], 'readwrite');
  await Promise.all([
    tx.objectStore('sessions').clear(),
    tx.objectStore('hands').clear(),
    tx.objectStore('kv').clear(),
    tx.done,
  ]);
}

/** Ask the browser not to clear our data when the phone is low on space. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    // ignore
  }
  return false;
}
