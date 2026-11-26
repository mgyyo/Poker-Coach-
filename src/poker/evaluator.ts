import { type Card, cardToInt, rankWord } from './cards';

/**
 * Hand evaluator for 5, 6 or 7 cards.
 *
 * Returns a single number: higher is better, equal means a tie.
 * Layout: category in bits 20-23, then up to five 4-bit rank "kickers" (rank index 0..12).
 */
export const Category = {
  HighCard: 0,
  Pair: 1,
  TwoPair: 2,
  Trips: 3,
  Straight: 4,
  Flush: 5,
  FullHouse: 6,
  Quads: 7,
  StraightFlush: 8,
} as const;
export type Category = (typeof Category)[keyof typeof Category];

export const CATEGORY_NAMES = [
  'High Card',
  'Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
];

/** STRAIGHT_HIGH[mask] = rank index of the top card of the best straight in a 13-bit rank mask, or -1. */
const STRAIGHT_HIGH = new Int8Array(8192);
/** Number of set bits in a 13-bit mask. */
const POPCOUNT = new Uint8Array(8192);

(function init() {
  for (let m = 0; m < 8192; m++) {
    let c = 0;
    for (let b = 0; b < 13; b++) if (m & (1 << b)) c++;
    POPCOUNT[m] = c;
    let best = -1;
    for (let hi = 12; hi >= 4; hi--) {
      const run = 0b11111 << (hi - 4);
      if ((m & run) === run) {
        best = hi;
        break;
      }
    }
    // Wheel: A-2-3-4-5 (ace = bit 12, deuce..five = bits 0..3), top card is the five (index 3).
    if (best < 0 && (m & 0b1000000001111) === 0b1000000001111) best = 3;
    STRAIGHT_HIGH[m] = best;
  }
})();

/** Does this 13-bit rank mask (bit 0 = deuce ... bit 12 = ace) contain a straight? */
export function maskHasStraight(mask: number): boolean {
  return STRAIGHT_HIGH[mask & 8191] >= 0;
}

function score(cat: number, k1 = 0, k2 = 0, k3 = 0, k4 = 0, k5 = 0): number {
  return (cat << 20) | (k1 << 16) | (k2 << 12) | (k3 << 8) | (k4 << 4) | k5;
}

/** Top `n` ranks (high to low) from a 13-bit mask, packed into kicker slots. */
function topRanks(mask: number, n: number): number[] {
  const out: number[] = [];
  for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
  return out;
}

// Reused buffers to avoid allocating on every call (evaluation runs many thousands of times for equity).
const counts = new Uint8Array(13);
const suitMasks = new Int32Array(4);

/** Evaluate 5-7 cards given as integers 0..51. */
export function evaluateInts(cards: ArrayLike<number>, length: number = cards.length): number {
  if (length < 5 || length > 7) throw new Error('Need 5 to 7 cards');
  counts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < length; i++) {
    const c = cards[i];
    const r = c >> 2;
    counts[r]++;
    suitMasks[c & 3] |= 1 << r;
    rankMask |= 1 << r;
  }

  // Flush / straight flush. With at most 7 cards, a flush rules out quads and full houses,
  // so we can return straight away.
  for (let s = 0; s < 4; s++) {
    const sm = suitMasks[s];
    if (POPCOUNT[sm] >= 5) {
      const sf = STRAIGHT_HIGH[sm];
      if (sf >= 0) return score(Category.StraightFlush, sf);
      const t = topRanks(sm, 5);
      return score(Category.Flush, t[0], t[1], t[2], t[3], t[4]);
    }
  }

  let quad = -1;
  let trip1 = -1;
  let trip2 = -1;
  let pair1 = -1;
  let pair2 = -1;
  let pair3 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = counts[r];
    if (n === 4) quad = r;
    else if (n === 3) {
      if (trip1 < 0) trip1 = r;
      else if (trip2 < 0) trip2 = r;
    } else if (n === 2) {
      if (pair1 < 0) pair1 = r;
      else if (pair2 < 0) pair2 = r;
      else if (pair3 < 0) pair3 = r;
    }
  }

  if (quad >= 0) {
    const kick = topRanks(rankMask & ~(1 << quad), 1)[0];
    return score(Category.Quads, quad, kick);
  }
  if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    const pairPart = Math.max(trip2, pair1);
    return score(Category.FullHouse, trip1, pairPart);
  }
  const st = STRAIGHT_HIGH[rankMask];
  if (st >= 0) return score(Category.Straight, st);
  if (trip1 >= 0) {
    const k = topRanks(rankMask & ~(1 << trip1), 2);
    return score(Category.Trips, trip1, k[0], k[1]);
  }
  if (pair2 >= 0) {
    const k = topRanks(rankMask & ~(1 << pair1) & ~(1 << pair2), 1);
    return score(Category.TwoPair, pair1, pair2, k[0]);
  }
  if (pair1 >= 0) {
    const k = topRanks(rankMask & ~(1 << pair1), 3);
    return score(Category.Pair, pair1, k[0], k[1], k[2]);
  }
  const k = topRanks(rankMask, 5);
  return score(Category.HighCard, k[0], k[1], k[2], k[3], k[4]);
}

/** Evaluate 5-7 cards given as strings like "As". */
export function evaluate(cards: Card[]): number {
  return evaluateInts(cards.map(cardToInt));
}

export function categoryOf(s: number): Category {
  return (s >> 20) as Category;
}

function kicker(s: number, i: number): number {
  return (s >> (16 - 4 * i)) & 0xf;
}

/** Plain-English description, e.g. "Full House, Kings full of Fives". */
export function describeScore(s: number): string {
  const cat = categoryOf(s);
  const k = [0, 1, 2, 3, 4].map((i) => kicker(s, i));
  switch (cat) {
    case Category.StraightFlush:
      return k[0] === 12 ? 'Royal Flush' : `Straight Flush, ${rankWord(k[0])} high`;
    case Category.Quads:
      return `Four of a Kind, ${rankWord(k[0], true)}`;
    case Category.FullHouse:
      return `Full House, ${rankWord(k[0], true)} full of ${rankWord(k[1], true)}`;
    case Category.Flush:
      return `Flush, ${rankWord(k[0])} high`;
    case Category.Straight:
      return `Straight, ${rankWord(k[0])} high`;
    case Category.Trips:
      return `Three of a Kind, ${rankWord(k[0], true)}`;
    case Category.TwoPair:
      return `Two Pair, ${rankWord(k[0], true)} and ${rankWord(k[1], true)}`;
    case Category.Pair:
      return `Pair of ${rankWord(k[0], true)}`;
    default:
      return `High Card, ${rankWord(k[0])}`;
  }
}

/** Describe the best hand made from these cards (5-7), or null if fewer than 5 cards. */
export function describeHand(cards: Card[]): string | null {
  if (cards.length < 5) return null;
  return describeScore(evaluate(cards));
}

/**
 * Short description for 2-4 cards (e.g. hole cards before the flop): "Pair of Aces" / "Ace-King".
 */
export function describePartial(cards: Card[]): string | null {
  if (cards.length >= 5) return describeHand(cards);
  if (cards.length === 0) return null;
  const ints = cards.map(cardToInt).map((c) => c >> 2);
  const cnt = new Map<number, number>();
  for (const r of ints) cnt.set(r, (cnt.get(r) ?? 0) + 1);
  const groups = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const [topRank, topCount] = groups[0];
  if (topCount === 4) return `Four of a Kind, ${rankWord(topRank, true)}`;
  if (topCount === 3) return `Three of a Kind, ${rankWord(topRank, true)}`;
  if (topCount === 2) {
    if (groups[1] && groups[1][1] === 2) {
      return `Two Pair, ${rankWord(topRank, true)} and ${rankWord(groups[1][0], true)}`;
    }
    return `Pair of ${rankWord(topRank, true)}`;
  }
  const sorted = [...ints].sort((a, b) => b - a);
  if (cards.length === 2) return `${rankWord(sorted[0])}-${rankWord(sorted[1])}`;
  return `High Card, ${rankWord(sorted[0])}`;
}

/** Compare two hands: >0 if a wins, <0 if b wins, 0 tie. */
export function compareHands(a: Card[], b: Card[]): number {
  return evaluate(a) - evaluate(b);
}
