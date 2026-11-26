import { describe, expect, it } from 'vitest';
import { legalActions, replay, type HandConfig } from './engine';
import { betPresets } from './sizing';

const cfg = (stacks: number[]): HandConfig => ({
  players: stacks.map((stack, i) => ({ seat: i + 1, name: `P${i + 1}`, stack })),
  button: 1,
  sb: 50,
  bb: 100,
  ante: 0,
  anteMode: 'none',
});

describe('bet size shortcuts', () => {
  it('preflop open: multiples of the big blind', () => {
    const s = replay(cfg([10000, 10000, 10000]), []);
    const p = betPresets(s, legalActions(s)!);
    expect(p.map((x) => [x.label, x.to])).toEqual([
      ['Min', 200],
      ['2.5x', 250],
      ['3x', 300],
      ['Pot', 350],
      ['4x', 400],
      ['All-in', 10000],
    ]);
  });

  it('postflop bet: fractions of the pot', () => {
    // Pot 300 on the flop.
    const s = replay(cfg([10000, 10000, 10000]), [
      { seat: 1, kind: 'call' },
      { seat: 2, kind: 'call' },
      { seat: 3, kind: 'check' },
    ]);
    const p = betPresets(s, legalActions(s)!);
    expect(p.map((x) => [x.label, x.to])).toEqual([
      ['Min', 100],
      ['½ pot', 150],
      ['⅔ pot', 200],
      ['¾ pot', 225],
      ['Pot', 300],
      ['All-in', 9900],
    ]);
  });

  it('pot-sized raise counts the call', () => {
    // Pot 300 on flop, P2 bets 100: pot is 400, P3 owes 100 -> pot raise to 100 + 500 = 600.
    const s = replay(cfg([10000, 10000, 10000]), [
      { seat: 1, kind: 'call' },
      { seat: 2, kind: 'call' },
      { seat: 3, kind: 'check' },
      { seat: 2, kind: 'bet', to: 100 },
    ]);
    const pot = betPresets(s, legalActions(s)!).find((x) => x.label === 'Pot');
    expect(pot?.to).toBe(600);
  });

  it('sizes bigger than the stack collapse into all-in', () => {
    const s = replay(cfg([10000, 10000, 320]), [{ seat: 1, kind: 'raise', to: 300 }, { seat: 2, kind: 'fold' }]);
    const p = betPresets(s, legalActions(s)!);
    expect(p).toEqual([{ label: 'All-in', to: 320, sub: '320' }]);
  });

  it('nothing to offer when raising is not allowed', () => {
    const s = replay(cfg([1000, 300]), [{ seat: 1, kind: 'raise', to: 1000 }]);
    expect(betPresets(s, legalActions(s)!)).toEqual([]);
  });
});
