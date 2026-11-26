/**
 * Win chance ("equity"): deal out the rest of the hand thousands of times, with each opponent
 * holding a hand drawn from their estimated range, and count how often you win.
 */
import { evaluateInts } from './evaluator';
import { COMBO_A, COMBO_B, NUM_COMBOS, type Range } from './ranges';

export interface EquityResult {
  /** Your share of the pot on average (wins + split shares), 0..1. */
  equity: number;
  /** Chance of winning outright. */
  win: number;
  /** Chance of a split. */
  tie: number;
  iterations: number;
}

export function makeRng(seed: number): () => number {
  // Small fast PRNG (mulberry32) so tests are repeatable.
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Sampler {
  combos: Int32Array;
  cum: Float64Array;
  total: number;
}

function buildSampler(range: Range, dead: Uint8Array): Sampler | null {
  const combos: number[] = [];
  const cum: number[] = [];
  let total = 0;
  for (let i = 0; i < NUM_COMBOS; i++) {
    const w = range[i];
    if (w <= 0 || dead[COMBO_A[i]] || dead[COMBO_B[i]]) continue;
    total += w;
    combos.push(i);
    cum.push(total);
  }
  if (combos.length === 0) return null;
  return { combos: Int32Array.from(combos), cum: Float64Array.from(cum), total };
}

function sample(s: Sampler, rng: () => number): number {
  const x = rng() * s.total;
  let lo = 0;
  let hi = s.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s.cum[mid] > x) hi = mid;
    else lo = mid + 1;
  }
  return s.combos[lo];
}

/**
 * Hero's equity against one range per opponent.
 * `board` has 0-5 known cards. Opponents with an empty range are treated as random hands.
 */
export function equityVsRanges(
  hero: number[],
  board: number[],
  ranges: Range[],
  iterations = 5000,
  rng: () => number = Math.random,
): EquityResult {
  if (hero.length !== 2) throw new Error('Need your two cards');
  if (ranges.length === 0) return { equity: 1, win: 1, tie: 0, iterations: 0 };
  const dead = new Uint8Array(52);
  for (const c of [...hero, ...board]) dead[c] = 1;
  const anyHand = new Float32Array(NUM_COMBOS).fill(1);
  const samplers = ranges.map((r) => buildSampler(r, dead) ?? buildSampler(anyHand, dead)!);

  const used = new Uint8Array(52);
  const heroCards = new Int32Array(7);
  const oppCards = ranges.map(() => new Int32Array(7));
  const fullBoard = new Int32Array(5);
  const nb = board.length;
  for (let i = 0; i < nb; i++) fullBoard[i] = board[i];
  heroCards[0] = hero[0];
  heroCards[1] = hero[1];

  let wins = 0;
  let ties = 0;
  let share = 0;
  let done = 0;
  for (let it = 0; it < iterations; it++) {
    used.set(dead);
    let ok = true;
    for (let o = 0; o < samplers.length && ok; o++) {
      let tries = 0;
      for (;;) {
        const c = sample(samplers[o], rng);
        const a = COMBO_A[c];
        const b = COMBO_B[c];
        if (!used[a] && !used[b]) {
          used[a] = 1;
          used[b] = 1;
          oppCards[o][0] = a;
          oppCards[o][1] = b;
          break;
        }
        if (++tries > 40) {
          ok = false;
          break;
        }
      }
    }
    if (!ok) continue;
    for (let i = nb; i < 5; i++) {
      let c: number;
      do c = (rng() * 52) | 0;
      while (used[c]);
      used[c] = 1;
      fullBoard[i] = c;
    }
    for (let i = 0; i < 5; i++) heroCards[2 + i] = fullBoard[i];
    const mine = evaluateInts(heroCards, 7);
    let best = -1;
    let bestCount = 0;
    for (let o = 0; o < oppCards.length; o++) {
      const oc = oppCards[o];
      for (let i = 0; i < 5; i++) oc[2 + i] = fullBoard[i];
      const v = evaluateInts(oc, 7);
      if (v > best) {
        best = v;
        bestCount = 1;
      } else if (v === best) bestCount++;
    }
    done++;
    if (mine > best) {
      wins++;
      share += 1;
    } else if (mine === best) {
      ties++;
      share += 1 / (bestCount + 1);
    }
  }
  if (done === 0) return { equity: 0, win: 0, tie: 0, iterations: 0 };
  return { equity: share / done, win: wins / done, tie: ties / done, iterations: done };
}
