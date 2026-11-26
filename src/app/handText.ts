import { type Card, cardLabel } from '../poker/cards';
import { BOARD_SIZE, type Street, STREETS, startHand } from '../poker/engine';
import { describeScore, evaluate } from '../poker/evaluator';
import { formatChips, formatNet } from '../poker/format';
import type { HandRecord } from './types';

export interface StreetBlock {
  street: Street;
  /** Pot at the start of the street. */
  potBefore: number;
  /** New board cards on this street. */
  cards: Card[];
  lines: string[];
}

export interface HandText {
  players: { seat: number; name: string; position: string; stack: number; isHero: boolean }[];
  blocks: StreetBlock[];
  showdown: string[];
  results: string[];
}

export function cardsText(cards: Card[]): string {
  return cards.map(cardLabel).join(' ');
}

/** Turn a saved hand into readable lines, street by street. */
export function handText(r: HandRecord): HandText {
  const start = startHand(r.config);
  const nameOf = (seat: number) =>
    seat === r.heroSeat ? 'You' : (start.players.find((p) => p.seat === seat)?.name ?? `Seat ${seat}`);
  const isYou = (seat: number) => seat === r.heroSeat;

  const players = start.players.map((p) => ({
    seat: p.seat,
    name: nameOf(p.seat),
    position: p.position,
    stack: p.startStack,
    isHero: isYou(p.seat),
  }));

  let pot = 0;
  const blocks: StreetBlock[] = [];
  const pre: StreetBlock = { street: 'preflop', potBefore: 0, cards: [], lines: [] };
  for (const post of r.posts) {
    const what = post.kind === 'sb' ? 'small blind' : post.kind === 'bb' ? 'big blind' : 'ante';
    pre.lines.push(`${nameOf(post.seat)} ${isYou(post.seat) ? 'post' : 'posts'} ${what} ${formatChips(post.amount)}`);
    pot += post.amount;
  }
  blocks.push(pre);

  let lastStreet: Street = 'preflop';
  for (const a of r.log) {
    if (a.street !== lastStreet) {
      // Add every street up to this one (normally just the next).
      for (let i = STREETS.indexOf(lastStreet) + 1; i <= STREETS.indexOf(a.street); i++) {
        const st = STREETS[i];
        blocks.push({ street: st, potBefore: pot, cards: r.board.slice(BOARD_SIZE[STREETS[i - 1]], BOARD_SIZE[st]), lines: [] });
      }
      lastStreet = a.street;
    }
    const who = nameOf(a.seat);
    const you = isYou(a.seat);
    const s = (verb: string, base: string) => (you ? base : verb);
    let line: string;
    switch (a.kind) {
      case 'fold':
        line = `${who} ${s('folds', 'fold')}`;
        break;
      case 'check':
        line = `${who} ${s('checks', 'check')}`;
        break;
      case 'call':
        line = `${who} ${s('calls', 'call')} ${formatChips(a.amount)}`;
        break;
      case 'bet':
        line = `${who} ${s('bets', 'bet')} ${formatChips(a.to)}`;
        break;
      case 'raise':
        line = `${who} ${s('raises', 'raise')} to ${formatChips(a.to)}`;
        break;
    }
    if (a.allIn) line += ' (all-in)';
    blocks[blocks.length - 1].lines.push(line);
    pot += a.amount;
  }
  // Board cards dealt after the betting ended (all-in run-out or checked down to the river).
  const last = STREETS.indexOf(lastStreet);
  for (let i = last + 1; i < STREETS.length && r.board.length >= BOARD_SIZE[STREETS[i]]; i++) {
    const st = STREETS[i];
    blocks.push({ street: st, potBefore: pot, cards: r.board.slice(BOARD_SIZE[STREETS[i - 1]], BOARD_SIZE[st]), lines: [] });
  }

  const showdown: string[] = [];
  if (r.showdown) {
    const known: Record<number, Card[]> = { ...r.shown };
    if (r.heroCards.length === 2) known[r.heroSeat] = r.heroCards;
    const live = new Set(r.pots.flatMap((p) => p.eligible));
    for (const seat of [...live].sort((a, b) => a - b)) {
      const cards = known[seat];
      if (cards) {
        const made = r.board.length === 5 ? ` — ${describeScore(evaluate([...cards, ...r.board]))}` : '';
        showdown.push(`${nameOf(seat)} ${isYou(seat) ? 'show' : 'shows'} ${cardsText(cards)}${made}`);
      } else showdown.push(`${nameOf(seat)}: cards not shown`);
    }
  }

  const results: string[] = [];
  let side = 0;
  r.pots.forEach((p, i) => {
    const w = r.winners[i] ?? [];
    if (p.eligible.length === 1) {
      if (r.showdown) results.push(`${formatChips(p.amount)} uncalled, back to ${nameOf(p.eligible[0])}`);
      else results.push(`${w.map(nameOf).join(', ')} ${isYou(w[0]) ? 'win' : 'wins'} ${formatChips(p.amount)}`);
      return;
    }
    const label = i === 0 ? 'Main pot' : `Side pot ${++side}`;
    const verb = w.length > 1 ? 'split' : isYou(w[0]) ? 'win' : 'wins';
    results.push(`${label} ${formatChips(p.amount)}: ${w.map(nameOf).join(' and ')} ${verb}`);
  });
  for (const p of players) {
    const n = r.net[p.seat] ?? 0;
    if (n !== 0) results.push(`${p.name} ${formatNet(n)}`);
  }

  return { players, blocks, showdown, results };
}
