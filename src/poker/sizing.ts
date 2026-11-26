import { type HandState, type LegalActions, potSize } from './engine';
import { formatChips } from './format';

export interface SizePreset {
  label: string;
  /** "To" amount for the bet/raise. */
  to: number;
  sub: string;
}

/**
 * Quick bet/raise sizes for the amount panel.
 * Pot-sized raise = call first, then raise by the size of the pot after the call.
 */
export function betPresets(s: HandState, la: LegalActions): SizePreset[] {
  if (!la.canBetOrRaise) return [];
  const bb = s.config.bb;
  const pot = potSize(s);
  const owed = Math.max(0, la.currentBet - la.committed);
  const potFrac = (f: number) => la.currentBet + f * (pot + owed);

  const raw: Array<[string, number]> = [['Min', la.minTo]];
  if (s.street === 'preflop') {
    if (la.currentBet <= bb) {
      raw.push(['2x', 2 * bb], ['2.5x', 2.5 * bb], ['3x', 3 * bb], ['4x', 4 * bb]);
    } else {
      raw.push(['2.5x', 2.5 * la.currentBet], ['3x', 3 * la.currentBet], ['4x', 4 * la.currentBet]);
    }
    raw.push(['Pot', potFrac(1)]);
  } else if (la.isBet) {
    raw.push(['⅓ pot', potFrac(1 / 3)], ['½ pot', potFrac(1 / 2)], ['⅔ pot', potFrac(2 / 3)]);
    raw.push(['¾ pot', potFrac(3 / 4)], ['Pot', potFrac(1)]);
  } else {
    raw.push(['2.5x', 2.5 * la.currentBet], ['3x', 3 * la.currentBet], ['Pot', potFrac(1)]);
  }

  const out: SizePreset[] = [];
  const seen = new Set<number>();
  for (const [label, amount] of raw) {
    const to = Math.min(la.maxTo, Math.max(la.minTo, Math.round(amount)));
    if (to >= la.maxTo || seen.has(to)) continue;
    seen.add(to);
    out.push({ label, to, sub: formatChips(to) });
  }
  out.sort((a, b) => a.to - b.to);
  out.push({ label: 'All-in', to: la.maxTo, sub: formatChips(la.maxTo) });
  return out;
}
