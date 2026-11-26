import { describe, expect, it } from 'vitest';
import { type Card, cardToInt, parseCards } from './cards';
import { type Action, type HandConfig, replay } from './engine';
import { equityVsRanges, makeRng } from './equity';
import { evaluateInts } from './evaluator';
import { analyzeDraws, mRatio, potOddsText, requiredEquity } from './odds';
import {
  NUM_COMBOS,
  type Range,
  comboIndex,
  drawStrength,
  handPercentile,
  inTopPct,
  narrowRange,
  readOpponents,
  readPreflop,
  rangeSize,
  topRange,
} from './ranges';

const ints = (s: string) => parseCards(s).map(cardToInt);

function exactRange(cards: string): Range {
  const r = new Float32Array(NUM_COMBOS);
  const [a, b] = ints(cards);
  r[comboIndex(a, b)] = 1;
  return r;
}

/** Exact equity of hero vs one known hand, by trying every possible board. */
function exactEquity(hero: string, villain: string, board: string): number {
  const h = ints(hero);
  const v = ints(villain);
  const b = board ? ints(board) : [];
  const used = new Set([...h, ...v, ...b]);
  const deck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c));
  const need = 5 - b.length;
  let share = 0;
  let n = 0;
  const rec = (start: number, picked: number[]) => {
    if (picked.length === need) {
      const full = [...b, ...picked];
      const x = evaluateInts([...h, ...full]);
      const y = evaluateInts([...v, ...full]);
      share += x > y ? 1 : x === y ? 0.5 : 0;
      n++;
      return;
    }
    for (let i = start; i < deck.length; i++) rec(i + 1, [...picked, deck[i]]);
  };
  rec(0, []);
  return share / n;
}

describe('starting hand ranking', () => {
  it('puts the best hands on top and the worst at the bottom', () => {
    expect(handPercentile('As', 'Ah')).toBeLessThan(1);
    expect(handPercentile('As', 'Kd')).toBeLessThan(6);
    expect(handPercentile('7s', '2d')).toBeGreaterThan(95);
    expect(inTopPct('Ks', 'Qs', 10)).toBe(true);
    expect(inTopPct('9s', '4d', 30)).toBe(false);
  });

  it('builds ranges of about the right size', () => {
    expect(rangeSize(topRange(100))).toBeCloseTo(100, 5);
    for (const pct of [5, 15, 30, 50]) {
      const size = rangeSize(topRange(pct));
      expect(size).toBeGreaterThanOrEqual(pct);
      expect(size).toBeLessThan(pct + 2);
    }
  });
});

describe('win chance (equity)', () => {
  it('matches exact numbers for known hands', () => {
    const rng = makeRng(1);
    const cases: Array<[string, string, string]> = [
      ['As Ah', 'Kc Kd', ''],
      ['As Ks', 'Qh Qd', ''],
      ['As Ks', 'Qh Jh', 'Qs 7s 2d'],
      ['8h 9h', 'Ac Kd', '7c 6d 2s'],
      ['Jc Tc', 'Ah Ad', 'Qc 9d 2c 3h'],
    ];
    for (const [hero, villain, board] of cases) {
      const exact = exactEquity(hero, villain, board);
      const mc = equityVsRanges(ints(hero), board ? ints(board) : [], [exactRange(villain)], 20000, rng);
      expect(Math.abs(mc.equity - exact)).toBeLessThan(0.012);
    }
  });

  it('AA against random hands', () => {
    const rng = makeRng(2);
    expect(equityVsRanges(ints('As Ah'), [], [topRange(100)], 20000, rng).equity).toBeCloseTo(0.852, 1);
    // Against two random hands about 73-74%.
    const two = equityVsRanges(ints('As Ah'), [], [topRange(100), topRange(100)], 20000, rng).equity;
    expect(two).toBeGreaterThan(0.71);
    expect(two).toBeLessThan(0.755);
  });

  it('the nuts on the river always wins', () => {
    const r = equityVsRanges(ints('Ah Kh'), ints('Qh Jh Th 2c 3d'), [topRange(100)], 2000, makeRng(3));
    expect(r.equity).toBe(1);
  });

  it('a split pot counts as half', () => {
    // Board plays: royal flush on board.
    const r = equityVsRanges(ints('2c 3d'), ints('As Ks Qs Js Ts'), [topRange(100)], 2000, makeRng(4));
    expect(r.equity).toBeCloseTo(0.5, 5);
    expect(r.tie).toBe(1);
  });

  it('nobody left means you win', () => {
    expect(equityVsRanges(ints('2c 3d'), [], []).equity).toBe(1);
  });
});

describe('outs and draws', () => {
  it('flush draw with two overcards: 15 outs', () => {
    const d = analyzeDraws(parseCards('As Ks'), parseCards('Qs 7s 2d'))!;
    expect(d.outs).toHaveLength(15);
    expect(d.draws).toEqual(['Flush draw']);
    expect(d.byRiver).toBeCloseTo(1 - (32 * 31) / (47 * 46), 6);
  });

  it('open-ended straight draw', () => {
    const d = analyzeDraws(parseCards('8h 9h'), parseCards('7c 6d 2s'))!;
    expect(d.draws).toEqual(['Open-ended straight draw']);
    // 8 straight cards + 6 cards that pair your 8 or 9.
    expect(d.outs).toHaveLength(14);
  });

  it('gutshot', () => {
    const d = analyzeDraws(parseCards('9h 8c'), parseCards('6d 5s Kc'))!;
    expect(d.draws).toEqual(['Gutshot straight draw']);
  });

  it('board pairing is not an out', () => {
    // Pair of sevens: a 2 on the turn gives everyone the same two pair, so it doesn't count.
    const d = analyzeDraws(parseCards('7h 8h'), parseCards('7c 2s Kd'))!;
    expect(d.outs.some((c: Card) => c[0] === '2')).toBe(false);
    expect(d.outs.filter((c: Card) => c[0] === '8')).toHaveLength(3);
    expect(d.outs.filter((c: Card) => c[0] === '7')).toHaveLength(2);
  });

  it('draw strength for range narrowing', () => {
    expect(drawStrength(cardToInt('As'), cardToInt('Ks'), ints('Qs 7s 2d'))).toBe(1);
    expect(drawStrength(cardToInt('8h'), cardToInt('9h'), ints('7c 6d 2s'))).toBe(1);
    expect(drawStrength(cardToInt('9h'), cardToInt('8c'), ints('6d 5s Kc'))).toBe(0.5);
    expect(drawStrength(cardToInt('4h'), cardToInt('3c'), ints('Ks 7d Qc'))).toBe(0);
  });
});

describe('pot odds', () => {
  it('works out what you need to call', () => {
    expect(requiredEquity(300, 100)).toBe(0.25);
    expect(potOddsText(300, 100)).toBe('3 to 1');
    expect(requiredEquity(300, 0)).toBe(0);
    expect(mRatio(3000, 50, 100, 10, 'each', 9)).toBeCloseTo(3000 / 240, 6);
  });
});

describe('reading opponents', () => {
  const cfg: HandConfig = {
    players: [1, 2, 3, 4, 5, 6].map((seat) => ({ seat, name: `P${seat}`, stack: 10000 })),
    button: 1,
    sb: 50,
    bb: 100,
    ante: 0,
    anteMode: 'none',
  };
  const A = (seat: number, kind: Action['kind'], to?: number): Action => ({ seat, kind, to });

  it('labels preflop actions with a range size', () => {
    // UTG (4) opens, CO (6) calls, BTN (1) 3-bets, BB checks... (BB folds here)
    const s = replay(cfg, [A(4, 'raise', 250), A(5, 'fold'), A(6, 'call'), A(1, 'raise', 900)]);
    const utg = readPreflop(s, 4, 1);
    expect(utg.label).toBe('raised first in from UTG');
    expect(utg.pct).toBe(14);
    expect(readPreflop(s, 6, 1).label).toBe('called a raise');
    expect(readPreflop(s, 1, 1).label).toBe('re-raised (3-bet)');
    // Looser players get wider ranges.
    expect(readPreflop(s, 4, 2).pct).toBe(28);
  });

  it('big blind who checks has any hand', () => {
    const s = replay(cfg, [A(4, 'call'), A(5, 'fold'), A(6, 'fold'), A(1, 'fold'), A(2, 'fold'), A(3, 'check')]);
    expect(readPreflop(s, 3).label).toBe('checked in the big blind');
    expect(readPreflop(s, 4).label).toBe('limped (just called the big blind)');
  });

  it('a raise on the flop narrows towards strong hands', () => {
    const board = ints('Ks 7d 2c');
    const wide = topRange(100);
    const after = narrowRange(wide, board, ['raise'], new Set(board));
    const kq = comboIndex(cardToInt('Kh'), cardToInt('Qh'));
    const junk = comboIndex(cardToInt('4h'), cardToInt('3c'));
    expect(after[kq]).toBe(1);
    expect(after[junk]).toBeCloseTo(0.1, 5);
    // Combos using board cards are removed.
    expect(after[comboIndex(cardToInt('Ks'), cardToInt('Qh'))]).toBe(0);
  });

  it('a check-raise points to stronger hands than a plain raise', () => {
    const board = ints('Ks 8h 3c');
    const wide = topRange(15);
    const raise = narrowRange(wide, board, ['raise'], new Set(board));
    const checkRaise = narrowRange(wide, board, ['check', 'raise'], new Set(board));
    expect(rangeSize(checkRaise)).toBeLessThan(rangeSize(raise));
    // A set of eights stays in; king-ten (top pair, weak kicker) mostly drops out of a check-raise.
    expect(checkRaise[comboIndex(cardToInt('8d'), cardToInt('8s'))]).toBeGreaterThan(0.5);
    expect(checkRaise[comboIndex(cardToInt('Kh'), cardToInt('Td'))]).toBeLessThan(0.2);
  });

  it('builds ranges for everyone still in the hand', () => {
    const s = replay(cfg, [
      A(4, 'raise', 250), A(5, 'fold'), A(6, 'fold'), A(1, 'call'), A(2, 'fold'), A(3, 'fold'),
      A(4, 'bet', 300),
    ]);
    const reads = readOpponents(s, 1, ints('Ah Qh'), ints('Ks 7d 2c'));
    expect(reads.map((r) => r.seat)).toEqual([4]);
    expect(reads[0].postflop).toEqual(['flop: bet']);
    expect(rangeSize(reads[0].range)).toBeLessThan(rangeSize(reads[0].preflop.range));
  });
});
