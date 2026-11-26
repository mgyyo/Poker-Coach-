import { describe, expect, it } from 'vitest';
import { parseCards } from '../poker/cards';
import type { Action } from '../poker/engine';
import {
  addActions,
  canFinish,
  currentState,
  discardHand,
  finishHand,
  newSession,
  potViews,
  setBoard,
  setHeroCards,
  setManualWinners,
  setShown,
  startNextHand,
  undoAction,
} from './sessionOps';

function session6() {
  return newSession({
    gameType: 'cash',
    tableSize: 6,
    heroSeat: 1,
    button: 1,
    settings: { sb: 50, bb: 100, ante: 0, anteMode: 'none' },
    defaultStack: 10_000,
    names: { 2: 'Mike' },
    emptySeats: [6],
    now: 1_700_000_000_000,
  });
}

const A = (seat: number, kind: Action['kind'], to?: number): Action => ({ seat, kind, to });

describe('session flow', () => {
  it('creates seats with names, empty seats, and hero', () => {
    const s = session6();
    expect(s.seats.map((x) => x.name)).toEqual(['You', 'Mike', 'Seat 3', 'Seat 4', 'Seat 5', 'Seat 6']);
    expect(s.seats[5].empty).toBe(true);
  });

  it('plays a hand where everyone folds and moves the button', () => {
    let s = startNextHand(session6());
    // 5 players: BTN 1 (hero), SB 2, BB 3, UTG 4, CO 5.
    expect(currentState(s.current!).toAct).toBe(4);
    s = addActions(s, [A(4, 'fold'), A(5, 'fold'), A(1, 'raise', 250), A(2, 'fold'), A(3, 'fold')]);
    expect(canFinish(s)).toBe(true);
    const { session, record } = finishHand(s, 1_700_000_100_000);
    expect(record.heroNet).toBe(150);
    expect(record.showdown).toBe(false);
    expect(session.seats[0].stack).toBe(10_150);
    expect(session.seats[1].stack).toBe(9_950);
    expect(session.button).toBe(2);
    expect(session.handCount).toBe(1);
    expect(session.current).toBe(null);
    expect(session.lastResult?.text).toBe('You win 400');
    // Next hand: Mike is on the button.
    const next = startNextHand(session);
    expect(next.current!.number).toBe(2);
    expect(next.current!.config.button).toBe(2);
  });

  it('undo removes the last action', () => {
    let s = startNextHand(session6());
    s = addActions(s, [A(4, 'fold'), A(5, 'call')]);
    s = undoAction(s);
    expect(s.current!.actions).toEqual([A(4, 'fold')]);
    expect(currentState(s.current!).toAct).toBe(5);
  });

  it('rejects illegal actions without changing the hand', () => {
    const s = startNextHand(session6());
    expect(() => addActions(s, [A(2, 'fold')])).toThrow();
    expect(s.current!.actions).toEqual([]);
  });

  it('works out the winner at showdown from known cards', () => {
    let s = startNextHand(session6());
    s = setHeroCards(s, parseCards('As Ah'));
    s = addActions(s, [
      A(4, 'fold'), A(5, 'fold'), A(1, 'raise', 300), A(2, 'call'), A(3, 'fold'),
      A(2, 'check'), A(1, 'bet', 400), A(2, 'call'),
      A(2, 'check'), A(1, 'check'),
      A(2, 'check'), A(1, 'check'),
    ]);
    expect(currentState(s.current!).phase).toBe('showdown');
    s = setBoard(s, parseCards('2c 7d 9h Js 3c'));
    expect(canFinish(s)).toBe(false); // Mike's cards unknown
    s = setShown(s, 2, parseCards('Kc Kd'));
    expect(potViews(s)[0].auto).toEqual([1]);
    const { session, record } = finishHand(s);
    expect(record.heroNet).toBe(800);
    expect(session.seats[0].stack).toBe(10_800);
    expect(record.pots).toEqual([{ amount: 1500, eligible: [1, 2] }]);
  });

  it('lets you pick the winner by hand when cards are unknown, including a split', () => {
    let s = startNextHand(session6());
    s = addActions(s, [
      A(4, 'fold'), A(5, 'fold'), A(1, 'call'), A(2, 'call'), A(3, 'check'),
      A(2, 'check'), A(3, 'check'), A(1, 'check'),
      A(2, 'check'), A(3, 'check'), A(1, 'check'),
      A(2, 'check'), A(3, 'check'), A(1, 'check'),
    ]);
    expect(canFinish(s)).toBe(false);
    s = setManualWinners(s, 0, [3, 2]);
    expect(canFinish(s)).toBe(true);
    const { record } = finishHand(s);
    expect(record.payouts).toEqual({ 2: 150, 3: 150 });
  });

  it('will not let the same card be used twice', () => {
    let s = startNextHand(session6());
    s = setHeroCards(s, parseCards('As Kd'));
    expect(() => setBoard(s, parseCards('As 7d 2c'))).toThrow();
    expect(() => setShown(s, 2, parseCards('Kd 2c'))).toThrow();
  });

  it('skips broke players next hand and can discard a hand', () => {
    let s = session6();
    s = { ...s, seats: s.seats.map((x) => (x.seat === 3 ? { ...x, stack: 0 } : x)) };
    s = startNextHand(s);
    expect(s.current!.config.players.map((p) => p.seat)).toEqual([1, 2, 4, 5]);
    s = discardHand(s);
    expect(s.current).toBe(null);
  });

  it('all-in with side pot: chips add up after the hand', () => {
    let s = session6();
    s = { ...s, seats: s.seats.map((x) => (x.seat === 4 ? { ...x, stack: 1000 } : x)) };
    s = startNextHand(s);
    s = addActions(s, [A(4, 'raise', 1000), A(5, 'fold'), A(1, 'raise', 3000), A(2, 'fold'), A(3, 'call')]);
    // Flop: SB folded, BB (3) first.
    s = addActions(s, [A(3, 'bet', 2000), A(1, 'call')]);
    s = addActions(s, [A(3, 'check'), A(1, 'check'), A(3, 'check'), A(1, 'check')]);
    expect(currentState(s.current!).phase).toBe('showdown');
    const pv = potViews(s);
    expect(pv.map((p) => p.amount)).toEqual([3050, 8000]);
    s = setManualWinners(s, 0, [4]);
    s = setManualWinners(s, 1, [1]);
    const before = s.seats.reduce((a, x) => a + x.stack, 0);
    const { session } = finishHand(s);
    expect(session.seats.reduce((a, x) => a + x.stack, 0)).toBe(before);
    expect(session.seats.find((x) => x.seat === 4)!.stack).toBe(3050);
  });
});
