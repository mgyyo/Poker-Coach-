import { describe, expect, it } from 'vitest';
import type { Action } from '../poker/engine';
import { DEFAULT_LOOSENESS } from '../poker/ranges';
import { addActions, finishHand, newSession, potViews, setManualWinners, startNextHand } from './sessionOps';
import { HERO_KEY, computeStats, loosenessOf, playerKey, playerType, pfrPct, vpipPct } from './stats';
import type { HandRecord, Session } from './types';

const A = (seat: number, kind: Action['kind'], to?: number): Action => ({ seat, kind, to });

function session(): Session {
  return newSession({
    gameType: 'cash',
    tableSize: 3,
    heroSeat: 1,
    button: 1,
    settings: { sb: 50, bb: 100, ante: 0, anteMode: 'none' },
    defaultStack: 100000,
    names: { 2: 'Mike' },
  });
}

/** Play hands with the given action lists (button kept on seat 1 every hand). */
function play(handsActions: Action[][]): HandRecord[] {
  let s = session();
  const out: HandRecord[] = [];
  for (const acts of handsActions) {
    s = { ...s, button: 1 };
    s = startNextHand(s);
    s = addActions(s, acts);
    // At a showdown, give each pot to the first player who can win it.
    potViews(s).forEach((v, i) => {
      if (!v.winners) s = setManualWinners(s, i, [v.eligible[0]]);
    });
    const r = finishHand(s);
    out.push(r.record);
    s = r.session;
  }
  return out;
}

describe('player stats', () => {
  it('keys players by name, unnamed seats by session, and you as hero', () => {
    expect(playerKey('s1', 1, 'You', 1)).toBe(HERO_KEY);
    expect(playerKey('s1', 2, 'Mike', 1)).toBe('name:mike');
    expect(playerKey('s1', 3, 'Seat 3', 1)).toBe('s1#3');
  });

  it('counts VPIP and PFR', () => {
    // Button 1 (you), SB 2 (Mike), BB 3.
    const hands = play([
      [A(1, 'raise', 300), A(2, 'call'), A(3, 'fold'), A(2, 'check'), A(1, 'bet', 300), A(2, 'fold')],
      [A(1, 'fold'), A(2, 'call'), A(3, 'check'), A(2, 'bet', 100), A(3, 'call'), A(2, 'check'), A(3, 'check'), A(2, 'check'), A(3, 'check')],
      [A(1, 'fold'), A(2, 'fold')],
    ]);
    const st = computeStats(hands);
    const hero = st.get(HERO_KEY)!;
    expect(hero.hands).toBe(3);
    expect(vpipPct(hero)).toBe(33);
    expect(pfrPct(hero)).toBe(33);
    const mike = st.get('name:mike')!;
    expect(mike.vpip).toBe(2);
    expect(mike.pfr).toBe(0);
    expect(mike.threeBetChances).toBe(1);
    expect(mike.aggressive).toBe(1);
    // BB checking or folding is not "voluntary".
    const bb = [...st.values()].find((x) => x.name === 'Seat 3')!;
    expect(bb.vpip).toBe(0);
    expect(bb.calls).toBe(1);
  });

  it('labels a player after enough hands and adjusts how wide we think they play', () => {
    const many: Action[][] = [];
    for (let i = 0; i < 20; i++) many.push([A(1, 'fold'), A(2, 'call'), A(3, 'check'), A(2, 'check'), A(3, 'check'), A(2, 'check'), A(3, 'check'), A(2, 'check'), A(3, 'check')]);
    const st = computeStats(play(many));
    const mike = st.get('name:mike')!;
    expect(vpipPct(mike)).toBe(100);
    expect(playerType(mike)!.label).toBe('Loose-passive');
    expect(loosenessOf(mike)).toBeGreaterThan(DEFAULT_LOOSENESS);
    expect(loosenessOf(undefined)).toBe(DEFAULT_LOOSENESS);
    expect(playerType(st.get(HERO_KEY)!)!.label).toBe('Tight-passive');
  });
});
