/** Outs, draws, pot odds and stack-size numbers. */
import { type Card, cardToInt, intToCard } from './cards';
import { type HandState, getPlayer } from './engine';
import { Category, categoryOf, evaluateInts, maskHasStraight } from './evaluator';

/** Hand category for 2-7 cards (pairs/trips/quads only below 5 cards). */
function categoryAny(cards: number[]): number {
  if (cards.length >= 5) return categoryOf(evaluateInts(cards));
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c >> 2, (counts.get(c >> 2) ?? 0) + 1);
  const n = [...counts.values()].sort((a, b) => b - a);
  if (n[0] === 4) return Category.Quads;
  if (n[0] === 3) return Category.Trips;
  if (n[0] === 2 && n[1] === 2) return Category.TwoPair;
  if (n[0] === 2) return Category.Pair;
  return Category.HighCard;
}

export interface DrawInfo {
  /** Cards that improve your hand to a better kind of hand (that the board alone doesn't make). */
  outs: Card[];
  /** e.g. "Flush draw", "Open-ended straight draw", "Gutshot straight draw". */
  draws: string[];
  /** Chance of hitting one of the outs on the next card, and by the river. */
  nextCard: number;
  byRiver: number;
}

export function analyzeDraws(hole: Card[], board: Card[]): DrawInfo | null {
  if (hole.length !== 2 || board.length < 3 || board.length > 4) return null;
  const h = hole.map(cardToInt);
  const b = board.map(cardToInt);
  const known = new Set([...h, ...b]);
  const current = categoryAny([...h, ...b]);
  const holeRanks = new Set(h.map((c) => c >> 2));
  const outs: Card[] = [];
  for (let c = 0; c < 52; c++) {
    if (known.has(c)) continue;
    const mine = categoryAny([...h, ...b, c]);
    const boardOnly = categoryAny([...b, c]);
    // Must improve, must beat what the board alone makes, and must use your cards
    // (pairing one of your ranks, or making a straight or better).
    if (mine > current && mine > boardOnly && (mine >= Category.Straight || holeRanks.has(c >> 2))) {
      outs.push(intToCard(c));
    }
  }

  const draws: string[] = [];
  const all = [...h, ...b];
  if (current < Category.Flush) {
    for (let suit = 0; suit < 4; suit++) {
      const n = all.filter((c) => (c & 3) === suit).length;
      const mine = h.filter((c) => (c & 3) === suit).length;
      if (n === 4 && mine > 0) draws.push('Flush draw');
    }
  }
  if (current < Category.Straight) {
    let mask = 0;
    let boardMask = 0;
    for (const c of all) mask |= 1 << (c >> 2);
    for (const c of b) boardMask |= 1 << (c >> 2);
    let completing = 0;
    for (let r = 0; r < 13; r++) {
      const bit = 1 << r;
      if (mask & bit) continue;
      if (maskHasStraight(mask | bit) && !maskHasStraight(boardMask | bit)) completing++;
    }
    if (completing >= 2) draws.push('Open-ended straight draw');
    else if (completing === 1) draws.push('Gutshot straight draw');
  }

  const unseen = 52 - known.size;
  const n = outs.length;
  const nextCard = n / unseen;
  const cardsToCome = 5 - board.length;
  const byRiver = cardsToCome === 2 ? 1 - ((unseen - n) * (unseen - n - 1)) / (unseen * (unseen - 1)) : nextCard;
  return { outs, draws, nextCard, byRiver };
}

/** Share of the final pot you need to win for a call to break even. */
export function requiredEquity(pot: number, toCall: number): number {
  if (toCall <= 0) return 0;
  return toCall / (pot + toCall);
}

/** Pot odds as "3 to 1" (pot : call). */
export function potOddsText(pot: number, toCall: number): string {
  if (toCall <= 0) return '';
  const r = pot / toCall;
  return `${r >= 10 ? Math.round(r) : Math.round(r * 10) / 10} to 1`;
}

/** Chips behind that can actually be won/lost between you and the biggest other stack still in. */
export function effectiveStack(s: HandState, seat: number): number {
  const me = getPlayer(s, seat);
  const others = s.players.filter((p) => !p.folded && p.seat !== seat).map((p) => p.stack + p.committed);
  if (others.length === 0) return me.stack;
  return Math.max(0, Math.min(me.stack + me.committed, Math.max(...others)) - me.committed);
}

/** Stack-to-pot ratio. */
export function spr(effStack: number, pot: number): number {
  return pot > 0 ? effStack / pot : Infinity;
}

/** Tournament "M": how many rounds of blinds and antes your stack lasts. */
export function mRatio(stack: number, sb: number, bb: number, ante: number, anteMode: 'none' | 'each' | 'bb', players: number): number {
  const antes = anteMode === 'each' ? ante * players : anteMode === 'bb' ? ante : 0;
  const round = sb + bb + antes;
  return round > 0 ? stack / round : Infinity;
}
