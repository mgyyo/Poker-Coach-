import { describe, expect, it } from 'vitest';
import { parseCards } from './cards';
import { type Action, type HandConfig, applyAction, legalActions, replay } from './engine';
import { advise, adviceToAction } from './advice';

/** 6 players, button seat 1: SB 2, BB 3, UTG 4, HJ 5, CO 6. */
function table(stacks = [10000, 10000, 10000, 10000, 10000, 10000], button = 1): HandConfig {
  return {
    players: stacks.map((stack, i) => ({ seat: i + 1, name: `P${i + 1}`, stack })),
    button,
    sb: 50,
    bb: 100,
    ante: 0,
    anteMode: 'none',
  };
}
const A = (seat: number, kind: Action['kind'], to?: number): Action => ({ seat, kind, to });

function adviceFor(hero: number, cards: string, actions: Action[], cfg = table(), equity?: number) {
  const state = replay(cfg, actions);
  return advise({ state, heroSeat: hero, heroCards: parseCards(cards), equity });
}

describe('preflop advice', () => {
  it('raises aces first in', () => {
    const a = adviceFor(4, 'As Ah', [])!;
    expect(a.action).toBe('raise');
    expect(a.to).toBe(250);
    expect(a.headline).toBe('Raise to 250');
  });

  it('folds junk from early position', () => {
    expect(adviceFor(4, '7s 2d', [])!.action).toBe('fold');
  });

  it('opens wider on the button', () => {
    const a = adviceFor(1, 'Ks 9s', [A(4, 'fold'), A(5, 'fold'), A(6, 'fold')])!;
    expect(a.action).toBe('raise');
  });

  it('checks a bad hand in the big blind instead of folding', () => {
    const a = adviceFor(3, '7s 2d', [A(4, 'call'), A(5, 'fold'), A(6, 'fold'), A(1, 'fold'), A(2, 'call')])!;
    expect(a.action).toBe('check');
  });

  it('re-raises ace-king against a raise', () => {
    const a = adviceFor(1, 'As Kd', [A(4, 'raise', 300), A(5, 'fold'), A(6, 'fold')])!;
    expect(a.action).toBe('raise');
    expect(a.to).toBe(900);
  });

  it('folds a weak hand to a raise', () => {
    expect(adviceFor(1, 'Qs 6d', [A(4, 'raise', 300), A(5, 'fold'), A(6, 'fold')])!.action).toBe('fold');
  });

  it('pushes all-in or folds with a short stack', () => {
    const short = table([800, 10000, 10000, 10000, 10000, 10000]);
    const a = adviceFor(1, 'As 5d', [A(4, 'fold'), A(5, 'fold'), A(6, 'fold')], short)!;
    expect(a.action).toBe('allin');
    expect(a.to).toBe(800);
    expect(adviceFor(1, '8s 3d', [A(4, 'fold'), A(5, 'fold'), A(6, 'fold')], short)!.action).toBe('fold');
  });

  it('goes all-in with aces facing a 4-bet', () => {
    const a = adviceFor(4, 'As Ah', [A(4, 'raise', 300), A(5, 'raise', 900), A(6, 'fold'), A(1, 'fold'), A(2, 'fold'), A(3, 'fold'), A(4, 'raise', 2200), A(5, 'raise', 5000)])!;
    expect(a.action).toBe('allin');
  });

  it('gives nothing when it is not your turn or your cards are unknown', () => {
    expect(adviceFor(1, 'As Ah', [])).toBe(null);
    const state = replay(table(), []);
    expect(advise({ state, heroSeat: 4, heroCards: [] })).toBe(null);
  });
});

describe('after the flop', () => {
  // Heads-up on the flop: UTG raised, BTN (hero, seat 1) called. Pot 750 (with the blinds). UTG bets 400.
  const facingBet = [A(4, 'raise', 300), A(5, 'fold'), A(6, 'fold'), A(1, 'call'), A(2, 'fold'), A(3, 'fold'), A(4, 'bet', 400)];

  it('folds when the win chance is below the pot odds', () => {
    // Pot after the bet: 1,150; call 400 -> need 400/1,550 = 26%.
    const a = adviceFor(1, '9s 8s', facingBet, table(), 0.2)!;
    expect(a.action).toBe('fold');
    expect(a.reason).toContain('20%');
    expect(a.reason).toContain('26%');
  });

  it('calls when the win chance beats the pot odds', () => {
    expect(adviceFor(1, '9s 8s', facingBet, table(), 0.4)!.action).toBe('call');
  });

  it('raises when far ahead', () => {
    const a = adviceFor(1, 'As Ah', facingBet, table(), 0.85)!;
    expect(a.action).toBe('raise');
    expect(a.to).toBe(1200);
  });

  it('bets for value when checked to with a strong hand', () => {
    const checked = [A(4, 'raise', 300), A(5, 'fold'), A(6, 'fold'), A(1, 'call'), A(2, 'fold'), A(3, 'fold'), A(4, 'check')];
    const a = adviceFor(1, 'As Ah', checked, table(), 0.75)!;
    expect(a.action).toBe('bet');
    expect(a.to).toBe(500); // about 2/3 of the 750 pot, rounded
    expect(adviceFor(1, '9s 8s', checked, table(), 0.3)!.action).toBe('check');
  });

  it('continuation-bets small after raising before the flop', () => {
    // Hero (UTG, seat 4) raised, BB called; BB checks the flop.
    const acts = [A(4, 'raise', 300), A(5, 'fold'), A(6, 'fold'), A(1, 'fold'), A(2, 'fold'), A(3, 'call'), A(3, 'check')];
    const a = adviceFor(4, 'As Kd', acts, table(), 0.45)!;
    expect(a.action).toBe('bet');
    expect(a.to).toBe(220); // 1/3 of the 650 pot (300 + 300 + SB 50), rounded
  });

  it('waits for the win chance after the flop', () => {
    expect(adviceFor(1, '9s 8s', facingBet, table(), undefined)).toBe(null);
  });
});

describe('doing what the coach says', () => {
  it('turns advice into a legal move', () => {
    const state = replay(table(), []);
    const la = legalActions(state)!;
    const a = advise({ state, heroSeat: 4, heroCards: parseCards('As Ah') })!;
    const act = adviceToAction(a, la);
    expect(act).toEqual({ seat: 4, kind: 'raise', to: 250 });
    expect(applyAction(state, act).currentBet).toBe(250);
  });

  it('all-in advice when you can only call becomes a call', () => {
    const cfg = table([10000, 10000, 10000, 600, 10000, 10000]);
    const state = replay(cfg, [A(4, 'fold'), A(5, 'fold'), A(6, 'fold'), A(1, 'raise', 10000), A(2, 'fold')]);
    // Seat 3 (BB) has 10000 and faces an all-in: plenty of chips, so raising isn't possible (nobody left to raise).
    const la = legalActions(state)!;
    const act = adviceToAction({ action: 'allin', headline: '', reason: '', confidence: 'clear', to: la.maxTo }, la);
    expect(act.kind).toBe('call');
  });
});
