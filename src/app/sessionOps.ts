/**
 * Pure functions that move a session forward: start a hand, record actions, finish the hand.
 * The UI calls these and saves the returned session. No browser APIs here, so it's all testable.
 */
import { type Card, allDistinct } from '../poker/cards';
import {
  type Action,
  type HandState,
  applyAction,
  getPlayer,
  pots as statePots,
  replay,
} from '../poker/engine';
import { formatChips } from '../poker/format';
import { autoWinners, settle } from '../poker/showdown';
import { applyResult, buildHandConfig, buttonFor, type SeatInfo, type TableSettings } from '../poker/table';
import type { GameType, HandInProgress, HandRecord, Session } from './types';

export function uid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export interface NewSessionOptions {
  name?: string;
  gameType: GameType;
  tableSize: number;
  heroSeat: number;
  button: number;
  settings: TableSettings;
  defaultStack: number;
  /** Optional names by seat number. */
  names?: Record<number, string>;
  /** Seats with nobody in them. */
  emptySeats?: number[];
  now?: number;
}

export function defaultSeatName(seat: number, heroSeat: number): string {
  return seat === heroSeat ? 'You' : `Seat ${seat}`;
}

export function newSession(o: NewSessionOptions): Session {
  const now = o.now ?? Date.now();
  const seats: SeatInfo[] = [];
  for (let seat = 1; seat <= o.tableSize; seat++) {
    seats.push({
      seat,
      name: o.names?.[seat]?.trim() || defaultSeatName(seat, o.heroSeat),
      stack: o.defaultStack,
      empty: seat !== o.heroSeat && (o.emptySeats ?? []).includes(seat),
      sittingOut: false,
    });
  }
  const d = new Date(now);
  const label = `${o.gameType === 'cash' ? 'Cash' : 'Tournament'} ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  return {
    id: uid(),
    name: o.name?.trim() || label,
    gameType: o.gameType,
    createdAt: now,
    updatedAt: now,
    tableSize: o.tableSize,
    heroSeat: o.heroSeat,
    startingStack: o.defaultStack,
    seats,
    button: o.button,
    settings: o.settings,
    handCount: 0,
    current: null,
    lastResult: null,
  };
}

function touch(s: Session, now = Date.now()): Session {
  return { ...s, updatedAt: now };
}

export function startNextHand(session: Session, now = Date.now()): Session {
  if (session.current) throw new Error('A hand is already in progress');
  const config = buildHandConfig(session.seats, session.button, session.settings);
  // Validate (throws if something is off, e.g. blinds of 0).
  replay(config, []);
  const current: HandInProgress = {
    id: uid(),
    number: session.handCount + 1,
    startedAt: now,
    config,
    actions: [],
    heroCards: [],
    board: [],
    shown: {},
    manualWinners: [],
  };
  return touch({ ...session, button: config.button, current }, now);
}

export function currentState(h: HandInProgress): HandState {
  return replay(h.config, h.actions);
}

function withCurrent(session: Session, patch: Partial<HandInProgress>): Session {
  if (!session.current) throw new Error('No hand in progress');
  return touch({ ...session, current: { ...session.current, ...patch } });
}

/** Record actions (validated by the engine; throws IllegalActionError if one isn't allowed). */
export function addActions(session: Session, actions: Action[]): Session {
  const h = session.current;
  if (!h) throw new Error('No hand in progress');
  let s = currentState(h);
  for (const a of actions) s = applyAction(s, a);
  return withCurrent(session, { actions: [...h.actions, ...actions], manualWinners: [] });
}

export function undoAction(session: Session): Session {
  const h = session.current;
  if (!h || h.actions.length === 0) return session;
  return withCurrent(session, { actions: h.actions.slice(0, -1), manualWinners: [] });
}

/** Cards already used anywhere in this hand, except the ones being edited. */
export function usedCards(h: HandInProgress, except: 'hero' | 'board' | number): Card[] {
  const out: Card[] = [];
  if (except !== 'hero') out.push(...h.heroCards);
  if (except !== 'board') out.push(...h.board);
  for (const [seat, cards] of Object.entries(h.shown)) {
    if (Number(seat) !== except) out.push(...cards);
  }
  return out;
}

function checkCards(cards: Card[], used: Card[], max: number) {
  if (cards.length > max) throw new Error(`At most ${max} cards`);
  if (!allDistinct([...cards, ...used])) throw new Error('That card is already used');
}

export function setHeroCards(session: Session, cards: Card[]): Session {
  const h = session.current!;
  checkCards(cards, usedCards(h, 'hero'), 2);
  return withCurrent(session, { heroCards: cards });
}

export function setBoard(session: Session, cards: Card[]): Session {
  const h = session.current!;
  checkCards(cards, usedCards(h, 'board'), 5);
  return withCurrent(session, { board: cards });
}

/** Set (or clear with null) the cards a player showed. */
export function setShown(session: Session, seat: number, cards: Card[] | null): Session {
  const h = session.current!;
  const shown = { ...h.shown };
  if (cards && cards.length > 0) {
    checkCards(cards, usedCards(h, seat), 2);
    shown[seat] = cards;
  } else delete shown[seat];
  return withCurrent(session, { shown });
}

export function setManualWinners(session: Session, potIndex: number, seats: number[]): Session {
  const h = session.current!;
  const mw = [...h.manualWinners];
  while (mw.length <= potIndex) mw.push(null);
  mw[potIndex] = seats.length ? [...seats].sort((a, b) => a - b) : null;
  return withCurrent(session, { manualWinners: mw });
}

/** Known hole cards by seat (hero + shown). */
export function knownHoleCards(session: Session): Record<number, Card[]> {
  const h = session.current!;
  const out: Record<number, Card[]> = { ...h.shown };
  if (h.heroCards.length === 2 && h.config.players.some((p) => p.seat === session.heroSeat)) {
    out[session.heroSeat] = h.heroCards;
  }
  return out;
}

export interface PotView {
  amount: number;
  eligible: number[];
  /** Winners worked out from cards. */
  auto: number[] | null;
  /** Winners to use: auto if known, else picked by hand. */
  winners: number[] | null;
}

export function potViews(session: Session): PotView[] {
  const h = session.current!;
  const s = currentState(h);
  const ps = statePots(s);
  const auto = autoWinners(ps, h.board, knownHoleCards(session));
  return ps.map((p, i) => ({
    amount: p.amount,
    eligible: p.eligible,
    auto: auto[i],
    winners: auto[i] ?? h.manualWinners[i] ?? null,
  }));
}

export function canFinish(session: Session): boolean {
  const h = session.current;
  if (!h) return false;
  const s = currentState(h);
  if (s.phase === 'betting') return false;
  return potViews(session).every((p) => p.winners && p.winners.length > 0);
}

/** Finish the hand: pay out, save to history, update stacks, move the button. */
export function finishHand(
  session: Session,
  now = Date.now(),
): { session: Session; record: HandRecord } {
  const h = session.current;
  if (!h) throw new Error('No hand in progress');
  const s = currentState(h);
  if (s.phase === 'betting') throw new Error('The hand is not over yet');
  const views = potViews(session);
  if (!views.every((p) => p.winners && p.winners.length)) throw new Error('Pick who won each pot');
  const winners = views.map((p) => p.winners!);
  const result = settle(s, winners);
  const heroIn = h.config.players.some((p) => p.seat === session.heroSeat);

  const record: HandRecord = {
    id: h.id,
    sessionId: session.id,
    number: h.number,
    startedAt: h.startedAt,
    endedAt: now,
    gameType: session.gameType,
    heroSeat: session.heroSeat,
    config: h.config,
    actions: h.actions,
    log: s.log,
    posts: s.posts,
    heroCards: h.heroCards,
    board: h.board,
    shown: h.shown,
    pots: result.pots,
    winners,
    payouts: result.payouts,
    net: result.net,
    finalStacks: result.finalStacks,
    heroNet: heroIn ? result.net[session.heroSeat] : null,
    showdown: s.phase === 'showdown',
  };

  const seats = applyResult(session.seats, result.finalStacks);
  const button = buttonFor(seats, session.button, true);
  const summary = summarize(session, s, result.payouts);
  return {
    record,
    session: {
      ...session,
      seats,
      button,
      handCount: h.number,
      current: null,
      lastResult: { number: h.number, heroNet: record.heroNet, text: summary },
      updatedAt: now,
    },
  };
}

function summarize(session: Session, s: HandState, payouts: Record<number, number>): string {
  const parts = Object.entries(payouts)
    .filter(([, amt]) => amt > 0)
    .map(([seat, amt]) => {
      const p = getPlayer(s, Number(seat));
      const who = Number(seat) === session.heroSeat ? 'You' : p.name;
      return `${who} ${Number(seat) === session.heroSeat ? 'win' : 'wins'} ${formatChips(amt)}`;
    });
  return parts.join(', ');
}

/** Throw away the hand in progress (e.g. started by mistake). Stacks are unchanged. */
export function discardHand(session: Session): Session {
  return touch({ ...session, current: null });
}

export function updateSeats(session: Session, seats: SeatInfo[]): Session {
  return touch({ ...session, seats });
}

export function updateSettings(session: Session, settings: TableSettings): Session {
  return touch({ ...session, settings });
}

export function setButton(session: Session, seat: number): Session {
  return touch({ ...session, button: seat });
}
