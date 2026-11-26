import type { Card } from './cards';
import { describeScore, evaluate } from './evaluator';
import { type HandState, pots as statePots } from './engine';
import { awardPots, type Pot } from './pots';

/** For each pot, the winning seats if they can be worked out from known cards, else null. */
export function autoWinners(
  pots: Pot[],
  board: Card[],
  hole: Record<number, Card[] | undefined>,
): (number[] | null)[] {
  return pots.map((pot) => {
    if (pot.eligible.length === 1) return [...pot.eligible];
    if (board.length !== 5) return null;
    let best = -1;
    let winners: number[] = [];
    for (const seat of pot.eligible) {
      const cards = hole[seat];
      if (!cards || cards.length !== 2) return null;
      const sc = evaluate([...cards, ...board]);
      if (sc > best) {
        best = sc;
        winners = [seat];
      } else if (sc === best) winners.push(seat);
    }
    return winners;
  });
}

/** Hand descriptions for every seat whose cards are known and the board is complete. */
export function handNames(
  board: Card[],
  hole: Record<number, Card[] | undefined>,
): Record<number, string> {
  const out: Record<number, string> = {};
  if (board.length !== 5) return out;
  for (const [seat, cards] of Object.entries(hole)) {
    if (cards && cards.length === 2) out[Number(seat)] = describeScore(evaluate([...cards, ...board]));
  }
  return out;
}

export interface HandResult {
  pots: Pot[];
  winners: number[][];
  /** Chips each seat collects. */
  payouts: Record<number, number>;
  /** Stack after the hand. */
  finalStacks: Record<number, number>;
  /** Chips won (+) or lost (-) this hand. */
  net: Record<number, number>;
}

/** Pay out the hand. For an uncontested hand `winners` can be omitted. */
export function settle(s: HandState, winners?: number[][]): HandResult {
  if (s.phase === 'betting') throw new Error('Hand is still being played');
  const pots = statePots(s);
  const w = winners ?? pots.map((p) => (p.eligible.length === 1 ? [...p.eligible] : []));
  const payouts = awardPots(pots, w, s.button);
  const finalStacks: Record<number, number> = {};
  const net: Record<number, number> = {};
  for (const p of s.players) {
    finalStacks[p.seat] = p.stack + (payouts[p.seat] ?? 0);
    net[p.seat] = finalStacks[p.seat] - p.startStack;
  }
  return { pots, winners: w, payouts, finalStacks, net };
}
