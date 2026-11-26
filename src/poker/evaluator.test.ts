import { describe, expect, it } from 'vitest';
import { cardToInt, intToCard, parseCards } from './cards';
import {
  Category,
  categoryOf,
  describeHand,
  describePartial,
  evaluate,
  evaluateInts,
} from './evaluator';

const ev = (s: string) => evaluate(parseCards(s));
const cat = (s: string) => categoryOf(ev(s));

describe('cards', () => {
  it('round-trips every card', () => {
    for (let i = 0; i < 52; i++) expect(cardToInt(intToCard(i))).toBe(i);
  });
  it('parses lists in different formats', () => {
    expect(parseCards('AsKd')).toEqual(['As', 'Kd']);
    expect(parseCards('as kd, 7C')).toEqual(['As', 'Kd', '7c']);
    expect(() => parseCards('Ax')).toThrow();
  });
});

describe('hand categories', () => {
  it.each([
    ['As Ks Qs Js Ts', Category.StraightFlush],
    ['5h 4h 3h 2h Ah', Category.StraightFlush],
    ['9c 9d 9h 9s 2c', Category.Quads],
    ['Kc Kd Kh 5s 5c', Category.FullHouse],
    ['2d 7d 9d Jd Ad', Category.Flush],
    ['5c 6d 7h 8s 9c', Category.Straight],
    ['Ac 2d 3h 4s 5c', Category.Straight],
    ['Tc Jd Qh Ks Ac', Category.Straight],
    ['7c 7d 7h Ks 2c', Category.Trips],
    ['Jc Jd 4h 4s 2c', Category.TwoPair],
    ['Qc Qd 9h 4s 2c', Category.Pair],
    ['Ac Jd 9h 4s 2c', Category.HighCard],
  ])('%s', (hand, expected) => {
    expect(cat(hand)).toBe(expected);
  });

  it('does not treat K-A-2-3-4 as a straight', () => {
    expect(cat('Kc Ad 2h 3s 4c')).toBe(Category.HighCard);
  });
});

describe('7-card hands', () => {
  it('picks the straight over trips', () => {
    expect(cat('5c 6d 7h 8s 9c 9d 9h')).toBe(Category.Straight);
  });
  it('picks flush over straight when the straight is not suited', () => {
    expect(cat('5s 6s 7s 8s 9h 2s Kd')).toBe(Category.Flush);
  });
  it('finds a straight flush hidden among 7 cards', () => {
    expect(cat('2s 3s 4s 5s 6s As Ks')).toBe(Category.StraightFlush);
    expect(describeHand(parseCards('2s 3s 4s 5s 6s As Ks'))).toBe('Straight Flush, Six high');
  });
  it('two sets of trips make a full house with the higher trips', () => {
    expect(describeHand(parseCards('Ac Ad Ah Kc Kd Kh 2s'))).toBe('Full House, Aces full of Kings');
  });
  it('trips plus two pairs uses the higher pair', () => {
    expect(describeHand(parseCards('3c 3d 3h Kc Kd Qh Qs'))).toBe('Full House, Threes full of Kings');
  });
  it('three pairs: best two pairs and best kicker', () => {
    expect(ev('Ac Ad Kc Kd Qc Qd 2s')).toBe(ev('Ac Ad Kc Kd Qh'));
    expect(describeHand(parseCards('Ac Ad Kc Kd Qc Qd 2s'))).toBe('Two Pair, Aces and Kings');
  });
  it('quads use the best kicker, even from a pair or trips', () => {
    expect(ev('9c 9d 9h 9s Kc Kd 2s')).toBe(ev('9c 9d 9h 9s Kh'));
    expect(ev('9c 9d 9h 9s Kc Kd Kh')).toBeGreaterThan(ev('9c 9d 9h 9s Qc Qd Qh'));
  });
  it('flush uses the top five suited cards', () => {
    expect(ev('2h 4h 6h 8h Th Qh Kc')).toBe(ev('4h 6h 8h Th Qh'));
  });
});

describe('comparisons', () => {
  it('ranks categories in order', () => {
    const order = [
      'Ac Jd 9h 4s 2c',
      'Qc Qd 9h 4s 2c',
      'Jc Jd 4h 4s 2c',
      '7c 7d 7h Ks 2c',
      'Ac 2d 3h 4s 5c',
      '2d 7d 9d Jd Ad',
      'Kc Kd Kh 5s 5c',
      '9c 9d 9h 9s 2c',
      '5h 4h 3h 2h Ah',
    ];
    for (let i = 1; i < order.length; i++) expect(ev(order[i])).toBeGreaterThan(ev(order[i - 1]));
  });
  it('wheel is the lowest straight', () => {
    expect(ev('2c 3d 4h 5s 6c')).toBeGreaterThan(ev('Ac 2d 3h 4s 5c'));
  });
  it('kickers decide pairs', () => {
    expect(ev('Ac Kd 7h 5s 3c 2d 9c')).toBeGreaterThan(ev('Ac Qd 7h 5s 3c 2d 9c'));
    expect(ev('Ac Ad Kh 5s 3c')).toBeGreaterThan(ev('Ac Ad Qh 5s 3c'));
  });
  it('the board can play for a tie', () => {
    const board = 'Kc Kd Qh Qs Ac';
    expect(ev(`${board} 2d 3h`)).toBe(ev(`${board} 4d 5h`));
  });
  it('fifth kicker counts for high card', () => {
    expect(ev('Ac Kd 9h 7s 3c')).toBeGreaterThan(ev('Ad Kc 9s 7h 2d'));
  });
});

describe('descriptions', () => {
  it.each([
    ['As Ks Qs Js Ts', 'Royal Flush'],
    ['5h 4h 3h 2h Ah', 'Straight Flush, Five high'],
    ['9c 9d 9h 9s 2c', 'Four of a Kind, Nines'],
    ['2d 7d 9d Jd Ad', 'Flush, Ace high'],
    ['Ac 2d 3h 4s 5c', 'Straight, Five high'],
    ['Jc Jd 4h 4s 2c', 'Two Pair, Jacks and Fours'],
    ['Qc Qd 9h 4s 2c', 'Pair of Queens'],
    ['Ac Jd 9h 4s 2c', 'High Card, Ace'],
  ])('%s -> %s', (hand, name) => {
    expect(describeHand(parseCards(hand))).toBe(name);
  });
  it('describes hole cards', () => {
    expect(describePartial(parseCards('As Kd'))).toBe('Ace-King');
    expect(describePartial(parseCards('7s 7d'))).toBe('Pair of Sevens');
  });
});

describe('exhaustive 5-card check', () => {
  it('matches the known counts for all 2,598,960 hands', () => {
    const counts = new Array(9).fill(0);
    const distinct = new Set<number>();
    const h = new Int32Array(5);
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) {
              h[0] = a;
              h[1] = b;
              h[2] = c;
              h[3] = d;
              h[4] = e;
              const s = evaluateInts(h, 5);
              counts[s >> 20]++;
              distinct.add(s);
            }
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
    // There are exactly 7,462 different 5-card hand strengths.
    expect(distinct.size).toBe(7462);
  }, 60_000);
});

describe('7-card evaluation equals best 5 of 7', () => {
  it('agrees with brute force on random hands', () => {
    let seed = 12345;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x80000000;
    };
    const five = new Int32Array(5);
    for (let t = 0; t < 20000; t++) {
      const deck = Array.from({ length: 52 }, (_, i) => i);
      for (let i = 0; i < 7; i++) {
        const j = i + Math.floor(rand() * (52 - i));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      const seven = deck.slice(0, 7);
      let best = -1;
      for (let skip1 = 0; skip1 < 7; skip1++)
        for (let skip2 = skip1 + 1; skip2 < 7; skip2++) {
          let k = 0;
          for (let i = 0; i < 7; i++) if (i !== skip1 && i !== skip2) five[k++] = seven[i];
          best = Math.max(best, evaluateInts(five, 5));
        }
      expect(evaluateInts(seven)).toBe(best);
    }
  });
});
