/**
 * Backups: one JSON file with all sessions, hands and settings.
 * The Anthropic API key is never included.
 */
import type { HandRecord, Session } from '../app/types';
import {
  KV_ACTIVE_SESSION,
  SECRET_KV_KEYS,
  allKV,
  getDB,
  getKV,
  listHands,
  listSessions,
} from './db';

export interface BackupFile {
  app: 'poker-coach';
  format: 1;
  exportedAt: string;
  sessions: Session[];
  hands: HandRecord[];
  settings: Record<string, unknown>;
}

export async function createBackup(now = new Date()): Promise<BackupFile> {
  const settings = await allKV();
  for (const k of SECRET_KV_KEYS) delete settings[k];
  return {
    app: 'poker-coach',
    format: 1,
    exportedAt: now.toISOString(),
    sessions: await listSessions(),
    hands: await listHands(),
    settings,
  };
}

export function backupFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `poker-coach-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Check a parsed file looks like one of our backups. Throws a readable error if not. */
export function validateBackup(data: unknown): BackupFile {
  if (!data || typeof data !== 'object') throw new Error('This file is not a Poker Coach backup.');
  const d = data as Partial<BackupFile>;
  if (d.app !== 'poker-coach') throw new Error('This file is not a Poker Coach backup.');
  if (d.format !== 1) throw new Error('This backup was made by a newer version of the app.');
  if (!Array.isArray(d.sessions) || !Array.isArray(d.hands)) {
    throw new Error('This backup file is damaged (missing sessions or hands).');
  }
  for (const s of d.sessions) {
    if (!s || typeof s.id !== 'string' || !Array.isArray(s.seats)) {
      throw new Error('This backup file is damaged (bad session).');
    }
  }
  for (const h of d.hands) {
    if (!h || typeof h.id !== 'string' || typeof h.sessionId !== 'string' || !h.config) {
      throw new Error('This backup file is damaged (bad hand).');
    }
  }
  return {
    app: 'poker-coach',
    format: 1,
    exportedAt: String(d.exportedAt ?? ''),
    sessions: d.sessions,
    hands: d.hands,
    settings: d.settings && typeof d.settings === 'object' ? d.settings : {},
  };
}

export interface ImportSummary {
  sessionsAdded: number;
  sessionsUpdated: number;
  handsAdded: number;
}

/**
 * Merge a backup into this device. Nothing is deleted. If a session exists in both places,
 * the more recently updated copy wins. Secret settings in the file are ignored.
 */
export async function importBackup(file: BackupFile): Promise<ImportSummary> {
  const db = await getDB();
  const summary: ImportSummary = { sessionsAdded: 0, sessionsUpdated: 0, handsAdded: 0 };
  const activeBefore = await getKV<string>(KV_ACTIVE_SESSION);

  const tx = db.transaction(['sessions', 'hands', 'kv'], 'readwrite');
  const sessions = tx.objectStore('sessions');
  const hands = tx.objectStore('hands');
  const kv = tx.objectStore('kv');

  for (const s of file.sessions) {
    const existing = await sessions.get(s.id);
    if (!existing) {
      await sessions.put(s);
      summary.sessionsAdded++;
    } else if ((s.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
      await sessions.put(s);
      summary.sessionsUpdated++;
    }
  }
  for (const h of file.hands) {
    if (!(await hands.get(h.id))) {
      await hands.put(h);
      summary.handsAdded++;
    }
  }
  for (const [k, v] of Object.entries(file.settings)) {
    if (SECRET_KV_KEYS.includes(k)) continue;
    if (k === KV_ACTIVE_SESSION) {
      // Only adopt the backup's active session if this device has none.
      if (!activeBefore && typeof v === 'string') await kv.put(v, k);
      continue;
    }
    await kv.put(v, k);
  }
  await tx.done;
  return summary;
}
