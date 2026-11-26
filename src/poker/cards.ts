/**
 * Cards are stored as two-character strings: rank + suit, e.g. "As", "Td", "7c".
 * Ranks: 2 3 4 5 6 7 8 9 T J Q K A. Suits: s (spades) h (hearts) d (diamonds) c (clubs).
 *
 * Internally (for fast evaluation) a card is an integer 0..51: rankIndex * 4 + suitIndex,
 * where rankIndex 0 = deuce ... 12 = ace.
 */
export type Card = string;

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

/** Ranks from high to low, handy for pickers. */
export const RANKS_HIGH_FIRST = 'AKQJT98765432';

export const SUIT_SYMBOL: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const SUIT_NAME: Record<string, string> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };

export function isCard(c: unknown): c is Card {
  return typeof c === 'string' && c.length === 2 && RANKS.includes(c[0]) && SUITS.includes(c[1]);
}

export function cardToInt(c: Card): number {
  const r = RANKS.indexOf(c[0]);
  const s = SUITS.indexOf(c[1]);
  if (r < 0 || s < 0 || c.length !== 2) throw new Error(`Bad card: ${c}`);
  return r * 4 + s;
}

export function intToCard(i: number): Card {
  if (!Number.isInteger(i) || i < 0 || i > 51) throw new Error(`Bad card index: ${i}`);
  return RANKS[i >> 2] + SUITS[i & 3];
}

/** Parse "AsKd" or "As Kd" or "As,Kd" into ["As","Kd"]. */
export function parseCards(text: string): Card[] {
  const clean = text.replace(/[\s,]+/g, '');
  if (clean.length % 2 !== 0) throw new Error(`Bad card list: ${text}`);
  const out: Card[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    const c = clean[i].toUpperCase() + clean[i + 1].toLowerCase();
    if (!isCard(c)) throw new Error(`Bad card: ${clean.slice(i, i + 2)}`);
    out.push(c);
  }
  return out;
}

export function fullDeck(): Card[] {
  const out: Card[] = [];
  for (let i = 0; i < 52; i++) out.push(intToCard(i));
  return out;
}

/** "T" -> "10", others unchanged. */
export function rankLabel(rank: string): string {
  return rank === 'T' ? '10' : rank;
}

export function cardLabel(c: Card): string {
  return rankLabel(c[0]) + SUIT_SYMBOL[c[1]];
}

const RANK_WORDS: Record<string, [string, string]> = {
  '2': ['Two', 'Twos'],
  '3': ['Three', 'Threes'],
  '4': ['Four', 'Fours'],
  '5': ['Five', 'Fives'],
  '6': ['Six', 'Sixes'],
  '7': ['Seven', 'Sevens'],
  '8': ['Eight', 'Eights'],
  '9': ['Nine', 'Nines'],
  T: ['Ten', 'Tens'],
  J: ['Jack', 'Jacks'],
  Q: ['Queen', 'Queens'],
  K: ['King', 'Kings'],
  A: ['Ace', 'Aces'],
};

export function rankWord(rankIndex: number, plural = false): string {
  return RANK_WORDS[RANKS[rankIndex]][plural ? 1 : 0];
}

/** True if the list has no repeated cards. */
export function allDistinct(cards: Card[]): boolean {
  return new Set(cards).size === cards.length;
}
