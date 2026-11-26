import { clockwiseFrom } from './positions';

export interface Contribution {
  seat: number;
  /** Total live chips this player put in during the hand (bets, blinds, per-player antes). */
  total: number;
  folded: boolean;
}

export interface Pot {
  amount: number;
  /** Seats that can win this pot (not folded, put in enough). */
  eligible: number[];
}

/**
 * Split the money into a main pot and side pots.
 *
 * `deadMoney` (e.g. a big-blind ante) belongs to the main pot and everyone still in can win it.
 * A pot with a single eligible player is an uncalled bet being returned (or an uncontested win).
 */
export function computePots(contribs: Contribution[], deadMoney = 0): Pot[] {
  const remaining = new Map<number, number>();
  for (const c of contribs) remaining.set(c.seat, c.total);
  const live = contribs.filter((c) => !c.folded).map((c) => c.seat);

  const pots: Pot[] = [];
  for (;;) {
    const activeLeft = live.filter((s) => (remaining.get(s) ?? 0) > 0);
    if (activeLeft.length === 0) break;
    const level = Math.min(...activeLeft.map((s) => remaining.get(s)!));
    let amount = 0;
    for (const [seat, rem] of remaining) {
      if (rem <= 0) continue;
      const take = Math.min(rem, level);
      amount += take;
      remaining.set(seat, rem - take);
    }
    const eligible = [...activeLeft].sort((a, b) => a - b);
    const last = pots[pots.length - 1];
    if (last && sameSeats(last.eligible, eligible)) last.amount += amount;
    else pots.push({ amount, eligible });
  }

  // Chips left over belong only to folded players (can't normally happen): add to the last pot.
  let leftover = 0;
  for (const rem of remaining.values()) leftover += rem;

  if (pots.length === 0) {
    const total = leftover + deadMoney;
    if (total > 0) pots.push({ amount: total, eligible: [...live].sort((a, b) => a - b) });
    return pots;
  }
  pots[pots.length - 1].amount += leftover;
  pots[0].amount += deadMoney;
  return pots;
}

function sameSeats(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((s, i) => s === b[i]);
}

export function totalPot(contribs: Contribution[], deadMoney = 0): number {
  return contribs.reduce((sum, c) => sum + c.total, deadMoney);
}

/**
 * Pay out pots. `winners[i]` are the seats splitting pot i.
 * Odd chips go one at a time to winners in clockwise order starting left of the button.
 * Returns seat -> chips won.
 */
export function awardPots(
  pots: Pot[],
  winners: number[][],
  button: number,
): Record<number, number> {
  const out: Record<number, number> = {};
  pots.forEach((pot, i) => {
    const w = winners[i];
    if (!w || w.length === 0) throw new Error(`No winner for pot ${i + 1}`);
    for (const s of w) {
      if (!pot.eligible.includes(s)) throw new Error(`Seat ${s} can't win pot ${i + 1}`);
    }
    const order = clockwiseFrom(w, button);
    const share = Math.floor(pot.amount / w.length);
    let odd = pot.amount - share * w.length;
    for (const s of order) {
      out[s] = (out[s] ?? 0) + share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd--;
    }
  });
  return out;
}
