/**
 * Hand ranges: which two-card hands a player is likely to hold.
 *
 * A range is a weight (0..1) for each of the 1,326 possible two-card combos.
 * Ranges are estimated from what a player did in the hand (raised first in, called, 3-bet...)
 * and then narrowed street by street (bets and raises mean stronger hands).
 */
import { type Card, RANKS, cardToInt } from './cards';
import { type HandState, type Street, BOARD_SIZE, STREETS } from './engine';
import { evaluateInts, maskHasStraight } from './evaluator';
import { PREFLOP_ORDER } from './preflopOrder';

export const NUM_COMBOS = 1326;

/** Combo i is cards COMBO_A[i] > COMBO_B[i] (card ints 0..51). */
export const COMBO_A = new Uint8Array(NUM_COMBOS);
export const COMBO_B = new Uint8Array(NUM_COMBOS);
/** Position of each combo's starting-hand class in PREFLOP_ORDER (0 = AA). */
export const COMBO_CLASS_RANK = new Uint8Array(NUM_COMBOS);
/** Share of all combos (0..100) at or above each class in PREFLOP_ORDER. */
export const CLASS_CUM_PCT: number[] = [];

const CLASS_RANK = new Map<string, number>(PREFLOP_ORDER.map((c, i) => [c, i]));

export function comboIndex(a: number, b: number): number {
  if (a < b) [a, b] = [b, a];
  return (a * (a - 1)) / 2 + b;
}

/** Starting-hand class like "AKs", "QJo", "77". */
export function classOfInts(a: number, b: number): string {
  let ra = a >> 2;
  let rb = b >> 2;
  if (ra < rb) [ra, rb] = [rb, ra];
  if (ra === rb) return RANKS[ra] + RANKS[rb];
  return RANKS[ra] + RANKS[rb] + ((a & 3) === (b & 3) ? 's' : 'o');
}

export function classOf(c1: Card, c2: Card): string {
  return classOfInts(cardToInt(c1), cardToInt(c2));
}

export function classCombos(cls: string): number {
  return cls.length === 2 ? 6 : cls[2] === 's' ? 4 : 12;
}

(function init() {
  for (let a = 1; a < 52; a++) {
    for (let b = 0; b < a; b++) {
      const i = comboIndex(a, b);
      COMBO_A[i] = a;
      COMBO_B[i] = b;
      COMBO_CLASS_RANK[i] = CLASS_RANK.get(classOfInts(a, b))!;
    }
  }
  let cum = 0;
  for (const c of PREFLOP_ORDER) {
    cum += classCombos(c);
    CLASS_CUM_PCT.push((cum / NUM_COMBOS) * 100);
  }
})();

/** "Top X%" of starting hands this hand belongs to, e.g. AKo -> 5. */
export function handPercentile(c1: Card, c2: Card): number {
  return CLASS_CUM_PCT[CLASS_RANK.get(classOf(c1, c2))!];
}

/** Is the hand within the top `pct`% of starting hands? */
export function inTopPct(c1: Card, c2: Card, pct: number): boolean {
  const r = CLASS_RANK.get(classOf(c1, c2))!;
  const before = r === 0 ? 0 : CLASS_CUM_PCT[r - 1];
  return before < pct;
}

export type Range = Float32Array;

/**
 * Top `pct`% of hands. Hands in the top `strongPct`% get weight `strongWeight`
 * (e.g. a player who just called probably doesn't have AA: they would have raised).
 */
export function topRange(pct: number, strongPct = 0, strongWeight = 1): Range {
  const r = new Float32Array(NUM_COMBOS);
  for (let i = 0; i < NUM_COMBOS; i++) {
    const k = COMBO_CLASS_RANK[i];
    const before = k === 0 ? 0 : CLASS_CUM_PCT[k - 1];
    if (before < pct) r[i] = before < strongPct ? strongWeight : 1;
  }
  return r;
}

/** Share of combos (0..100, by weight) a range covers. */
export function rangeSize(r: Range): number {
  let s = 0;
  for (let i = 0; i < NUM_COMBOS; i++) s += r[i];
  return (s / NUM_COMBOS) * 100;
}

// ---------------------------------------------------------------------------------------------
// Reading a player's preflop action
// ---------------------------------------------------------------------------------------------

/** How often a solid player raises first in from each position (percent of hands). */
export const OPEN_PCT: Record<string, number> = {
  UTG: 14,
  'UTG+1': 15,
  'UTG+2': 17,
  'UTG+3': 18,
  LJ: 19,
  HJ: 22,
  CO: 28,
  BTN: 42,
  SB: 38,
  BB: 25,
};

/** Players in free-chip games play looser than this baseline. Used when we know nothing else. */
export const DEFAULT_LOOSENESS = 1.3;

export interface PreflopRead {
  /** Roughly the top X% of hands. */
  pct: number;
  /** Plain-English summary, e.g. "raised first in from CO". */
  label: string;
  range: Range;
}

function shoveRangePct(stackBB: number): number {
  if (stackBB <= 8) return 45;
  if (stackBB <= 12) return 32;
  if (stackBB <= 16) return 24;
  if (stackBB <= 25) return 16;
  return 0;
}

/**
 * Estimate a player's range from their preflop actions this hand.
 * `looseness` scales how many hands they play (1 = solid regular, 2 = plays twice as many).
 */
export function readPreflop(s: HandState, seat: number, looseness = DEFAULT_LOOSENESS): PreflopRead {
  const p = s.players.find((x) => x.seat === seat)!;
  const bb = s.config.bb;
  const heads = s.players.length === 2;
  let raises = 0;
  let limpers = 0;
  let myRaises = 0;
  let last: { kind: string; raisesBefore: number; allIn: boolean; to: number; limpersBefore: number } | null = null;
  for (const a of s.log) {
    if (a.street !== 'preflop') break;
    if (a.seat === seat && a.kind !== 'fold') {
      last = { kind: a.kind, raisesBefore: raises, allIn: a.allIn, to: a.to, limpersBefore: limpers };
      if (a.kind === 'raise' || a.kind === 'bet') myRaises++;
    }
    if (a.kind === 'raise' || a.kind === 'bet') raises++;
    else if (a.kind === 'call' && raises === 0) limpers++;
  }
  const L = (x: number) => Math.min(100, x * looseness);
  const stackBB = p.startStack / bb;
  const pos = heads && p.position === 'BTN' ? 'BTN-HU' : p.position;

  if (!last) {
    return { pct: 100, label: 'has not acted yet', range: topRange(100) };
  }
  if (last.kind === 'raise' || last.kind === 'bet') {
    const level = last.raisesBefore + 1;
    let pct: number;
    let label: string;
    if (level === 1) {
      const base = pos === 'BTN-HU' ? 70 : (OPEN_PCT[pos] ?? 20);
      pct = L(base * (last.limpersBefore > 0 ? 0.8 : 1));
      label = last.limpersBefore > 0 ? `raised over limpers from ${p.position}` : `raised first in from ${p.position}`;
    } else if (level === 2) {
      pct = L(6);
      label = 're-raised (3-bet)';
    } else if (level === 3) {
      pct = L(2.5);
      label = '4-bet';
    } else {
      pct = L(1.8);
      label = '5-bet or more';
    }
    if (last.allIn && stackBB <= 25) {
      const shove = shoveRangePct(stackBB) * Math.min(looseness, 1.6);
      if (shove > pct) {
        pct = shove;
        label = `went all-in with ${Math.round(stackBB)} big blinds`;
      }
    }
    return { pct, label, range: topRange(pct) };
  }
  if (last.kind === 'call') {
    const k = last.raisesBefore;
    if (k === 0) {
      if (seat === s.sbSeat) return { pct: L(55), label: 'completed the small blind', range: topRange(L(55), 3, 0.3) };
      return { pct: L(40), label: 'limped (just called the big blind)', range: topRange(L(40), 3, 0.25) };
    }
    if (k === 1) {
      const isBB = seat === s.bbSeat;
      const pct = L(isBB ? 38 : 20);
      return { pct, label: isBB ? 'called a raise from the big blind' : 'called a raise', range: topRange(pct, 2.5, 0.35) };
    }
    if (k === 2) {
      const pct = L(myRaises > 0 ? 11 : 5);
      return { pct, label: myRaises > 0 ? 'raised, then called a re-raise' : 'called a re-raise', range: topRange(pct, 1.5, 0.4) };
    }
    const pct = L(3);
    return { pct, label: 'called a 4-bet or more', range: topRange(pct) };
  }
  // Checked (big blind option).
  return { pct: 100, label: 'checked in the big blind', range: topRange(100, L(8), 0.3) };
}

// ---------------------------------------------------------------------------------------------
// Narrowing after the flop
// ---------------------------------------------------------------------------------------------

/**
 * Draw strength of two hole cards on a board (flop or turn):
 * 1 for a flush draw or open-ended straight draw, 0.5 for a gutshot, 0 otherwise.
 * Draws must use at least one hole card.
 */
export function drawStrength(a: number, b: number, board: number[]): number {
  if (board.length >= 5) return 0;
  const all = [a, b, ...board];
  for (let suit = 0; suit < 4; suit++) {
    const n = all.filter((c) => (c & 3) === suit).length;
    const mine = ((a & 3) === suit ? 1 : 0) + ((b & 3) === suit ? 1 : 0);
    if (n === 4 && mine > 0) return 1;
  }
  let mask = 0;
  let boardMask = 0;
  for (const c of all) mask |= 1 << (c >> 2);
  for (const c of board) boardMask |= 1 << (c >> 2);
  if (maskHasStraight(mask)) return 0;
  let completing = 0;
  for (let r = 0; r < 13; r++) {
    const bit = 1 << r;
    if (mask & bit) continue;
    if (maskHasStraight(mask | bit) && !maskHasStraight(boardMask | bit)) completing++;
  }
  return completing >= 2 ? 1 : completing === 1 ? 0.5 : 0;
}

/**
 * Narrow a range given the player's actions on one street with this board.
 * Strength is measured as a percentile inside the player's own range, with draws counted as
 * medium-strength hands.
 */
export function narrowRange(range: Range, board: number[], kinds: string[], dead: Set<number>): Range {
  if (kinds.length === 0) return range;
  const idx: number[] = [];
  const strength: number[] = [];
  const draw: number[] = [];
  const cards = new Int32Array(7);
  for (let i = 0; i < NUM_COMBOS; i++) {
    if (range[i] <= 0) continue;
    const a = COMBO_A[i];
    const b = COMBO_B[i];
    if (dead.has(a) || dead.has(b)) continue;
    cards[0] = a;
    cards[1] = b;
    for (let j = 0; j < board.length; j++) cards[2 + j] = board[j];
    idx.push(i);
    strength.push(evaluateInts(cards, 2 + board.length));
    draw.push(drawStrength(a, b, board));
  }
  if (idx.length === 0) return range;
  // Percentile of made-hand strength within the range (by weight).
  const order = idx.map((_, k) => k).sort((x, y) => strength[x] - strength[y]);
  let total = 0;
  for (const k of order) total += range[idx[k]];
  const pctl = new Float32Array(idx.length);
  let run = 0;
  for (let j = 0; j < order.length; j++) {
    // Equal strengths share the same percentile.
    let end = j;
    let groupW = 0;
    while (end < order.length && strength[order[end]] === strength[order[j]]) groupW += range[idx[order[end++]]];
    for (let q = j; q < end; q++) pctl[order[q]] = (run + groupW / 2) / total;
    run += groupW;
    j = end - 1;
  }
  const out = new Float32Array(range);
  for (let i = 0; i < NUM_COMBOS; i++) {
    if (out[i] > 0 && (dead.has(COMBO_A[i]) || dead.has(COMBO_B[i]))) out[i] = 0;
  }
  for (let k = 0; k < idx.length; k++) {
    let p = pctl[k];
    if (draw[k] >= 1) p = Math.max(p, 0.6);
    else if (draw[k] > 0) p = Math.max(p, 0.4);
    let w = 1;
    let checked = false;
    for (const kind of kinds) {
      // A raise means a strong hand; a check-raise even more so. Some bluffs are kept.
      if (kind === 'raise') w *= p >= (checked ? 0.9 : 0.85) ? 1 : 0.1;
      else if (kind === 'bet') w *= p >= 0.45 ? 1 : 0.25;
      else if (kind === 'call') w *= p >= 0.3 ? (p >= 0.97 ? 0.7 : 1) : 0.2;
      else if (kind === 'check') {
        w *= p >= 0.9 ? 0.6 : 1;
        checked = true;
      }
    }
    out[idx[k]] = range[idx[k]] * w;
  }
  return out;
}

export interface OpponentRead {
  seat: number;
  preflop: PreflopRead;
  range: Range;
  /** What they did after the flop, e.g. ["flop: bet", "turn: check"]. */
  postflop: string[];
}

/**
 * Estimate the range of each player still in the hand (except `heroSeat`).
 * `board` may be shorter than the street needs (unknown cards): narrowing stops there.
 */
export function readOpponents(
  s: HandState,
  heroSeat: number,
  heroCards: number[],
  board: number[],
  looseness: Record<number, number> = {},
): OpponentRead[] {
  const out: OpponentRead[] = [];
  for (const p of s.players) {
    if (p.folded || p.seat === heroSeat) continue;
    const pre = readPreflop(s, p.seat, looseness[p.seat] ?? DEFAULT_LOOSENESS);
    let range = pre.range;
    const notes: string[] = [];
    for (const street of STREETS.slice(1) as Street[]) {
      const kinds = s.log.filter((a) => a.street === street && a.seat === p.seat).map((a) => a.kind);
      if (kinds.length === 0) continue;
      notes.push(`${street}: ${kinds.join(', ')}`);
      const need = BOARD_SIZE[street];
      if (board.length < need) continue;
      const shown = board.slice(0, need);
      const dead = new Set<number>([...heroCards, ...shown]);
      range = narrowRange(range, shown, kinds, dead);
    }
    out.push({ seat: p.seat, preflop: pre, range, postflop: notes });
  }
  return out;
}
