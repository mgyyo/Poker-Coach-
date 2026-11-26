import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { addActions, finishHand, newSession, startNextHand } from '../app/sessionOps';
import type { Session } from '../app/types';
import { createBackup, importBackup, validateBackup } from './backup';
import {
  KV_ACTIVE_SESSION,
  KV_API_KEY,
  clearAll,
  getKV,
  getSession,
  listHands,
  saveHandAndSession,
  saveSession,
  setKV,
} from './db';

function makeSession(): Session {
  return newSession({
    gameType: 'tournament',
    tableSize: 3,
    heroSeat: 1,
    button: 1,
    settings: { sb: 50, bb: 100, ante: 0, anteMode: 'none' },
    defaultStack: 1500,
  });
}

async function playOneHand(s: Session) {
  let x = startNextHand(s);
  x = addActions(x, [{ seat: 1, kind: 'fold' }, { seat: 2, kind: 'fold' }]);
  const { session, record } = finishHand(x);
  await saveHandAndSession(record, session);
  return session;
}

describe('storage and backups', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('saves and loads sessions and hands', async () => {
    const s = makeSession();
    await saveSession(s);
    const after = await playOneHand(s);
    expect((await getSession(s.id))!.handCount).toBe(1);
    expect(await listHands(s.id)).toHaveLength(1);
    expect(after.seats[2].stack).toBe(1550);
  });

  it('backup never contains the API key', async () => {
    await setKV(KV_API_KEY, 'sk-ant-secret');
    await setKV('displayMode', 'bb');
    const b = await createBackup();
    expect(JSON.stringify(b)).not.toContain('sk-ant-secret');
    expect(b.settings.displayMode).toBe('bb');
  });

  it('round-trips through a backup file into an empty device', async () => {
    const s = makeSession();
    await saveSession(s);
    await setKV(KV_ACTIVE_SESSION, s.id);
    await playOneHand(s);
    const text = JSON.stringify(await createBackup());

    await clearAll();
    const summary = await importBackup(validateBackup(JSON.parse(text)));
    expect(summary).toEqual({ sessionsAdded: 1, sessionsUpdated: 0, handsAdded: 1 });
    expect((await getSession(s.id))!.handCount).toBe(1);
    expect(await getKV(KV_ACTIVE_SESSION)).toBe(s.id);

    // Importing the same file again adds nothing.
    const again = await importBackup(validateBackup(JSON.parse(text)));
    expect(again).toEqual({ sessionsAdded: 0, sessionsUpdated: 0, handsAdded: 0 });
  });

  it('keeps the newer copy of a session', async () => {
    const s = makeSession();
    await saveSession(s);
    const oldBackup = await createBackup();
    await playOneHand(s); // device now newer than backup
    await importBackup(oldBackup);
    expect((await getSession(s.id))!.handCount).toBe(1);
  });

  it('ignores an API key smuggled into a backup file', async () => {
    const b = await createBackup();
    b.settings[KV_API_KEY] = 'sk-ant-from-file';
    await importBackup(b);
    expect(await getKV(KV_API_KEY)).toBeUndefined();
  });

  it('rejects files that are not backups', () => {
    expect(() => validateBackup({ hello: 1 })).toThrow(/not a Poker Coach backup/);
    expect(() => validateBackup(null)).toThrow();
    expect(() => validateBackup({ app: 'poker-coach', format: 2, sessions: [], hands: [] })).toThrow(/newer/);
    expect(() => validateBackup({ app: 'poker-coach', format: 1, sessions: [{}], hands: [] })).toThrow(/damaged/);
  });
});
