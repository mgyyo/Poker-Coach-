import { describe, expect, it } from 'vitest';
import { parseCards } from './cards';
import {
  type Action,
  type AnteMode,
  type HandConfig,
  type HandState,
  IllegalActionError,
  applyAction,
  fastForwardTo,
  getPlayer,
  legalActions,
  pots,
  potSize,
  replay,
  startHand,
} from './engine';
import { autoWinners, settle } from './showdown';

/** Table with seats 1..n and the given stacks. */
function cfg(
  stacks: number[],
  button = 1,
  sb = 50,
  bb = 100,
  ante = 0,
  anteMode: AnteMode = 'none',
): HandConfig {
  return {
    players: stacks.map((stack, i) => ({ seat: i + 1, name: `P${i + 1}`, stack })),
    button,
    sb,
    bb,
    ante,
    anteMode,
  };
}

const fold = (seat: number): Action => ({ seat, kind: 'fold' });
const check = (seat: number): Action => ({ seat, kind: 'check' });
const call = (seat: number): Action => ({ seat, kind: 'call' });
const bet = (seat: number, to: number): Action => ({ seat, kind: 'bet', to });
const raise = (seat: number, to: number): Action => ({ seat, kind: 'raise', to });

function play(c: HandConfig, ...actions: Action[]): HandState {
  return replay(c, actions);
}

describe('blinds and positions', () => {
  it('6-handed: blinds post and UTG acts first', () => {
    const s = startHand(cfg([1000, 1000, 1000, 1000, 1000, 1000], 1));
    expect(s.sbSeat).toBe(2);
    expect(s.bbSeat).toBe(3);
    expect(s.toAct).toBe(4);
    expect(s.players.map((p) => p.position)).toEqual(['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']);
    expect(getPlayer(s, 2).stack).toBe(950);
    expect(getPlayer(s, 3).stack).toBe(900);
    expect(potSize(s)).toBe(150);
    expect(s.currentBet).toBe(100);
  });

  it('button wraps around the table', () => {
    const s = startHand(cfg([1000, 1000, 1000, 1000], 4));
    expect(s.sbSeat).toBe(1);
    expect(s.bbSeat).toBe(2);
    expect(s.toAct).toBe(3);
  });

  it('heads-up: button posts the small blind and acts first preflop, last after', () => {
    let s = startHand(cfg([1000, 1000], 1));
    expect(s.sbSeat).toBe(1);
    expect(s.bbSeat).toBe(2);
    expect(s.toAct).toBe(1);
    s = applyAction(s, call(1));
    expect(s.toAct).toBe(2); // big blind option
    s = applyAction(s, check(2));
    expect(s.street).toBe('flop');
    expect(s.toAct).toBe(2);
  });

  it('works with non-consecutive seat numbers', () => {
    const c: HandConfig = {
      players: [
        { seat: 2, name: 'a', stack: 500 },
        { seat: 5, name: 'b', stack: 500 },
        { seat: 9, name: 'c', stack: 500 },
      ],
      button: 9,
      sb: 5,
      bb: 10,
      ante: 0,
      anteMode: 'none',
    };
    const s = startHand(c);
    expect(s.sbSeat).toBe(2);
    expect(s.bbSeat).toBe(5);
    expect(s.toAct).toBe(9);
  });

  it('short big blind is all-in, others still owe the full big blind', () => {
    const s = startHand(cfg([1000, 1000, 60], 1));
    const bbP = getPlayer(s, 3);
    expect(bbP.allIn).toBe(true);
    expect(bbP.committed).toBe(60);
    expect(s.currentBet).toBe(100);
    expect(legalActions(s)!.toCall).toBe(100);
  });

  it('per-player antes go in first', () => {
    const s = startHand(cfg([1000, 1000, 1000], 1, 50, 100, 10, 'each'));
    expect(potSize(s)).toBe(180);
    expect(getPlayer(s, 1).stack).toBe(990);
    expect(getPlayer(s, 3).stack).toBe(890);
    // Antes are not part of the bet to call.
    expect(legalActions(s)!.toCall).toBe(100);
  });

  it('big blind ante is posted by the big blind only, as dead money', () => {
    const s = startHand(cfg([1000, 1000, 1000], 1, 50, 100, 100, 'bb'));
    expect(potSize(s)).toBe(250);
    expect(getPlayer(s, 3).stack).toBe(800);
    expect(s.deadMoney).toBe(100);
  });
});

describe('betting order', () => {
  it('big blind gets the option when everyone limps', () => {
    let s = play(cfg([1000, 1000, 1000, 1000], 1), call(4), call(1), call(2));
    expect(s.toAct).toBe(3);
    const la = legalActions(s)!;
    expect(la.canCheck).toBe(true);
    expect(la.canBetOrRaise).toBe(true);
    s = applyAction(s, check(3));
    expect(s.street).toBe('flop');
    expect(s.toAct).toBe(2); // small blind first after the flop
  });

  it('skips folded players after the flop', () => {
    const s = play(cfg([1000, 1000, 1000, 1000], 1), call(4), call(1), fold(2), check(3));
    expect(s.street).toBe('flop');
    expect(s.toAct).toBe(3);
  });

  it('a raise makes earlier players act again', () => {
    let s = play(cfg([1000, 1000, 1000, 1000], 1), call(4), raise(1, 300));
    expect(s.toAct).toBe(2);
    s = play(s.config, call(4), raise(1, 300), fold(2), fold(3));
    expect(s.toAct).toBe(4);
    s = applyAction(s, call(4));
    expect(s.street).toBe('flop');
  });

  it('plays a full hand to showdown with checks', () => {
    const c = cfg([1000, 1000, 1000], 1);
    const s = play(
      c,
      call(1), call(2), check(3), // preflop
      check(2), check(3), check(1), // flop
      bet(2, 100), call(3), call(1), // turn
      check(2), check(3), check(1), // river
    );
    expect(s.phase).toBe('showdown');
    expect(potSize(s)).toBe(600);
  });

  it('rejects acting out of turn and illegal checks', () => {
    const s = startHand(cfg([1000, 1000, 1000], 1));
    expect(() => applyAction(s, call(2))).toThrow(IllegalActionError);
    expect(() => applyAction(s, check(1))).toThrow(IllegalActionError);
  });

  it('everyone folds: hand is over and the big blind wins', () => {
    const s = play(cfg([1000, 1000, 1000], 1), fold(1), fold(2));
    expect(s.phase).toBe('done');
    const r = settle(s);
    expect(r.net).toEqual({ 1: 0, 2: -50, 3: 50 });
  });

  it('uncalled bet comes back to the bettor', () => {
    const s = play(cfg([1000, 1000], 1), raise(1, 300), call(2), bet(2, 500), fold(1));
    expect(s.phase).toBe('done');
    const r = settle(s);
    expect(r.finalStacks).toEqual({ 1: 700, 2: 1300 });
  });
});

describe('raise sizes', () => {
  it('min raise is the size of the last raise', () => {
    let s = play(cfg([5000, 5000, 5000, 5000], 1), raise(4, 300));
    expect(s.minRaise).toBe(200);
    expect(legalActions(s)!.minTo).toBe(500);
    s = applyAction(s, raise(1, 1000));
    expect(legalActions(s)!.minTo).toBe(1700);
  });

  it('first bet after the flop: minimum is the big blind', () => {
    const s = play(cfg([1000, 1000], 1), call(1), check(2));
    const la = legalActions(s)!;
    expect(la.isBet).toBe(true);
    expect(la.minTo).toBe(100);
  });

  it('a raise bigger than the stack becomes all-in', () => {
    const s = play(cfg([1000, 400, 1000], 1), raise(1, 300), raise(2, 9999));
    const p = getPlayer(s, 2);
    expect(p.allIn).toBe(true);
    expect(p.committed).toBe(400);
    expect(s.log[s.log.length - 1].allIn).toBe(true);
  });

  it('calling with fewer chips than the bet is an all-in call', () => {
    const s = play(cfg([1000, 250, 1000], 1), raise(1, 500), call(2));
    const p = getPlayer(s, 2);
    expect(p.allIn).toBe(true);
    expect(p.total).toBe(250);
  });

  it('a short all-in does not reopen raising for players who already acted', () => {
    // Flop: P2 bets 100, P3 goes all-in for 150 (not a full raise). P1 still gets a full option.
    const base = cfg([5000, 5000, 250, 5000], 4);
    // Button 4: SB 1, BB 2, UTG 3
    let s = play(base, call(3), call(4), call(1), check(2));
    expect(s.street).toBe('flop');
    expect(s.toAct).toBe(1);
    s = applyAction(s, bet(1, 100));
    s = applyAction(s, call(2));
    s = applyAction(s, raise(3, 150)); // all-in, only +50
    expect(getPlayer(s, 3).allIn).toBe(true);
    expect(s.toAct).toBe(4);
    // Seat 4 has not acted yet on this street: may raise.
    expect(legalActions(s)!.canBetOrRaise).toBe(true);
    s = applyAction(s, call(4));
    // Seat 1 bet 100 and faces only +50: call or fold, no raise.
    expect(s.toAct).toBe(1);
    const la = legalActions(s)!;
    expect(la.canBetOrRaise).toBe(false);
    expect(la.toCall).toBe(50);
    expect(() => applyAction(s, raise(1, 400))).toThrow(IllegalActionError);
  });

  it('two short all-ins that add up to a full raise do reopen raising', () => {
    // Button 4, SB 1, BB 2, UTG 3. P3 and P4 are short.
    const base = cfg([5000, 5000, 250, 300], 4);
    let s = play(base, call(3), call(4), call(1), check(2));
    expect(s.street).toBe('flop');
    s = applyAction(s, bet(1, 100));
    s = applyAction(s, call(2));
    s = applyAction(s, raise(3, 150)); // P3 all-in: +50 (not a full raise)
    s = applyAction(s, raise(4, 200)); // P4 all-in: +50 more, +100 over P1's bet in total
    expect(getPlayer(s, 3).allIn && getPlayer(s, 4).allIn).toBe(true);
    expect(s.toAct).toBe(1);
    expect(legalActions(s)!.canBetOrRaise).toBe(true);
  });

  it('a tiny all-in bet keeps the minimum raise at one big blind', () => {
    const base = cfg([5000, 5000, 130], 1);
    // Button 1, SB 2, BB 3 (short).
    let s = play(base, call(1), call(2), check(3));
    s = applyAction(s, check(2));
    s = applyAction(s, bet(3, 30)); // all-in for 30
    expect(s.minRaise).toBe(100);
    expect(legalActions(s)!.minTo).toBe(130);
  });

  it('no raising when everyone else is all-in', () => {
    const s = play(cfg([1000, 300], 1), raise(1, 1000));
    // P2 faces all-in with only 300: can only call or fold.
    const la = legalActions(s)!;
    expect(la.canBetOrRaise).toBe(false);
    expect(la.callIsAllIn).toBe(true);
  });

  it('big stack facing a smaller all-in cannot raise (nobody to raise against)', () => {
    const s = play(cfg([300, 1000], 1), raise(1, 300));
    const la = legalActions(s)!;
    expect(la.canBetOrRaise).toBe(false);
    expect(la.toCall).toBe(200);
  });
});

describe('all-ins and side pots', () => {
  it('all-in and call preflop goes straight to showdown', () => {
    const s = play(cfg([1000, 1000], 1), raise(1, 1000), call(2));
    expect(s.phase).toBe('showdown');
    expect(s.street).toBe('preflop');
    expect(s.toAct).toBe(null);
  });

  it('three-way all-in builds main and side pots', () => {
    // Button 1, SB 2, BB 3.
    const s = play(cfg([500, 100, 300], 1), raise(1, 500), call(2), call(3));
    expect(s.phase).toBe('showdown');
    expect(pots(s)).toEqual([
      { amount: 300, eligible: [1, 2, 3] },
      { amount: 400, eligible: [1, 3] },
      { amount: 200, eligible: [1] },
    ]);
  });

  it('folded players money stays in the pot they put it in', () => {
    // P1 raises to 1000, P2 (300) calls all-in, P3 calls 1000; flop P3 bets, P1 folds.
    const s = play(
      cfg([5000, 300, 5000], 1, 50, 100),
      raise(1, 1000),
      call(2),
      call(3),
      bet(3, 2000),
      fold(1),
    );
    expect(s.phase).toBe('showdown');
    expect(pots(s)).toEqual([
      { amount: 900, eligible: [2, 3] },
      { amount: 3400, eligible: [3] },
    ]);
  });

  it('big blind ante is dead money in the main pot', () => {
    // UTG has 150 and shoves, SB folds, BB calls.
    const c = cfg([5000, 5000, 5000, 150], 1, 50, 100, 100, 'bb');
    // Button 1, SB 2, BB 3, UTG 4.
    const s = play(c, raise(4, 150), fold(1), fold(2), call(3));
    expect(s.phase).toBe('showdown');
    expect(pots(s)).toEqual([{ amount: 450, eligible: [3, 4] }]);
  });

  it('player all-in for the ante can only win the antes', () => {
    const c = cfg([10, 1000, 1000], 1, 50, 100, 10, 'each');
    const s = startHand(c);
    expect(getPlayer(s, 1).allIn).toBe(true);
    const s2 = play(c, call(2), check(3)); // P1 is all-in, P2 and P3 play on
    expect(s2.street).toBe('flop');
    expect(s2.toAct).toBe(2);
  });

  it('only one player left with chips: no more betting, run it out', () => {
    const s = play(cfg([1000, 400, 1000], 1), raise(1, 400), call(2), fold(3));
    expect(s.phase).toBe('showdown');
  });
});

describe('fast forward', () => {
  it('folds everyone between to reach the target seat', () => {
    const s = startHand(cfg([1000, 1000, 1000, 1000, 1000, 1000], 1));
    expect(fastForwardTo(s, 6)).toEqual([fold(4), fold(5)]);
    expect(fastForwardTo(s, 4)).toEqual([]);
  });

  it('checks when nobody has bet', () => {
    const s = play(cfg([1000, 1000, 1000, 1000], 1), call(4), call(1), call(2), check(3));
    expect(fastForwardTo(s, 1)).toEqual([check(2), check(3), check(4)]);
  });

  it('folds players facing a bet', () => {
    const s = play(cfg([1000, 1000, 1000, 1000], 1), raise(4, 300));
    expect(fastForwardTo(s, 3)).toEqual([fold(1), fold(2)]);
  });

  it('returns null if the target cannot be reached this street', () => {
    const s = play(cfg([1000, 1000, 1000, 1000], 1), fold(4));
    expect(fastForwardTo(s, 4)).toBe(null); // already folded
    // Everyone checks to the button, then the street ends before reaching a player who acted.
    const t = play(cfg([1000, 1000, 1000], 1), call(1), call(2), check(3), check(2));
    expect(fastForwardTo(t, 2)).toBe(null);
  });
});

describe('showdown', () => {
  it('works out winners from known cards', () => {
    const s = play(cfg([1000, 1000], 1), raise(1, 1000), call(2));
    const board = parseCards('2c 7d 9h Js Qc');
    const ps = pots(s);
    expect(autoWinners(ps, board, { 1: parseCards('As Ad'), 2: parseCards('Ks Kd') })).toEqual([[1]]);
    expect(autoWinners(ps, board, { 1: parseCards('As Kd'), 2: parseCards('Ah Kc') })).toEqual([[1, 2]]);
    expect(autoWinners(ps, board, { 1: parseCards('As Kd') })).toEqual([null]);
    expect(autoWinners(ps, board.slice(0, 4), { 1: parseCards('As Kd'), 2: parseCards('Ah Kc') })).toEqual([null]);
  });

  it('pays side pots to different winners', () => {
    const s = play(cfg([500, 100, 300], 1), raise(1, 500), call(2), call(3));
    // Short stack wins main, P3 wins side pot 1, P1 gets his extra 200 back.
    const r = settle(s, [[2], [3], [1]]);
    expect(r.finalStacks).toEqual({ 1: 200, 2: 300, 3: 400 });
    expect(Object.values(r.net).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('splits with the odd chip going to the first winner left of the button', () => {
    // Button 1, SB 2 (51, folds), BB 3. Pot of 251 split between seats 1 and 3.
    const s = play(
      cfg([1000, 1000, 1000], 1, 51, 100),
      call(1), fold(2), check(3),
      check(3), check(1),
      check(3), check(1),
      check(3), check(1),
    );
    expect(s.phase).toBe('showdown');
    expect(potSize(s)).toBe(251);
    const r = settle(s, [[1, 3]]);
    expect(r.payouts).toEqual({ 3: 126, 1: 125 });
  });

  it('refuses a winner who cannot win that pot', () => {
    const s = play(cfg([500, 100, 300], 1), raise(1, 500), call(2), call(3));
    expect(() => settle(s, [[2], [2], [1]])).toThrow();
  });
});

describe('random hands keep every chip accounted for', () => {
  it('simulates 3000 random hands', () => {
    let seed = 99;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x80000000;
    };
    const modes: AnteMode[] = ['none', 'each', 'bb'];
    for (let t = 0; t < 3000; t++) {
      const n = 2 + Math.floor(rand() * 8);
      const stacks = Array.from({ length: n }, () => 20 + Math.floor(rand() * 2000));
      const mode = modes[t % 3];
      const c = cfg(stacks, 1 + Math.floor(rand() * n), 10, 20, mode === 'none' ? 0 : 5, mode);
      const startTotal = stacks.reduce((a, b) => a + b, 0);
      let s = startHand(c);
      const actions: Action[] = [];
      while (s.phase === 'betting') {
        const la = legalActions(s)!;
        const p = getPlayer(s, la.seat);
        expect(p.folded || p.allIn).toBe(false);
        const r = rand();
        let a: Action;
        if (r < 0.15 && la.canCall) a = fold(la.seat);
        else if (r < 0.6) a = la.canCheck ? check(la.seat) : call(la.seat);
        else if (la.canBetOrRaise) {
          const to = la.minTo + Math.floor(rand() * (la.maxTo - la.minTo + 1));
          a = { seat: la.seat, kind: la.isBet ? 'bet' : 'raise', to };
        } else a = la.canCheck ? check(la.seat) : call(la.seat);
        actions.push(a);
        s = applyAction(s, a);
        const inPlay = s.players.reduce((sum, x) => sum + x.stack, 0) + potSize(s);
        expect(inPlay).toBe(startTotal);
        for (const x of s.players) expect(x.stack).toBeGreaterThanOrEqual(0);
      }
      // Replaying gives the same result.
      expect(replay(c, actions)).toEqual(s);
      const ps = pots(s);
      expect(ps.reduce((sum, p) => sum + p.amount, 0)).toBe(potSize(s));
      const winners = ps.map((p) => [p.eligible[Math.floor(rand() * p.eligible.length)]]);
      const res = settle(s, winners);
      const endTotal = Object.values(res.finalStacks).reduce((a, b) => a + b, 0);
      expect(endTotal).toBe(startTotal);
    }
  });
});
