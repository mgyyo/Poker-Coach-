import { blindSeats, clockwiseFrom, positionLabels } from './positions';
import { computePots, type Pot } from './pots';

/**
 * No-Limit Hold'em hand engine.
 *
 * A hand is fully described by its starting setup (HandConfig) plus the list of actions taken.
 * Every state is rebuilt by replaying actions, which makes undo trivial and keeps the logic pure.
 *
 * Amounts for bets and raises are "to" amounts: the player's total chips in front of them on this
 * street after the action (what you see on the table), not the extra chips added.
 */

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];
/** Board cards that should be showing on each street. */
export const BOARD_SIZE: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/** none = no ante; each = every player antes; bb = big blind pays the ante for the table. */
export type AnteMode = 'none' | 'each' | 'bb';

export interface HandPlayer {
  seat: number;
  name: string;
  stack: number;
}

export interface HandConfig {
  players: HandPlayer[];
  button: number;
  sb: number;
  bb: number;
  ante: number;
  anteMode: AnteMode;
}

export type ActionKind = 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface Action {
  seat: number;
  kind: ActionKind;
  /** For bet/raise: total on this street after the action. */
  to?: number;
}

export interface LoggedAction {
  seat: number;
  kind: ActionKind;
  street: Street;
  /** Player's total on this street after the action. */
  to: number;
  /** Chips this action added. */
  amount: number;
  allIn: boolean;
}

export interface Post {
  seat: number;
  kind: 'sb' | 'bb' | 'ante';
  amount: number;
}

export interface PlayerState {
  seat: number;
  name: string;
  position: string;
  startStack: number;
  /** Chips behind (not yet put in). */
  stack: number;
  /** Chips put in on the current street (live). */
  committed: number;
  /** Live chips put in during the whole hand (blinds, bets, per-player antes). */
  total: number;
  /** Dead chips posted (big-blind ante). */
  dead: number;
  folded: boolean;
  allIn: boolean;
  /** Has voluntarily acted on this street. */
  acted: boolean;
  /** The bet level right after this player's last action on this street. */
  actedAtBet: number;
}

export type Phase = 'betting' | 'showdown' | 'done';

export interface HandState {
  config: HandConfig;
  players: PlayerState[];
  button: number;
  sbSeat: number;
  bbSeat: number;
  street: Street;
  /** betting: someone must act. showdown: betting over, 2+ players left. done: one player left. */
  phase: Phase;
  /** Highest total on this street. */
  currentBet: number;
  /** A raise must add at least this much on top of currentBet (size of the last full bet/raise). */
  minRaise: number;
  /** Seat whose turn it is (null when betting is over). */
  toAct: number | null;
  /** Big-blind ante money: goes to the main pot. */
  deadMoney: number;
  posts: Post[];
  log: LoggedAction[];
}

export class IllegalActionError extends Error {}

function clonePlayers(ps: PlayerState[]): PlayerState[] {
  return ps.map((p) => ({ ...p }));
}

function cloneState(s: HandState): HandState {
  return { ...s, players: clonePlayers(s.players), posts: [...s.posts], log: [...s.log] };
}

export function getPlayer(s: HandState, seat: number): PlayerState {
  const p = s.players.find((x) => x.seat === seat);
  if (!p) throw new Error(`No player in seat ${seat}`);
  return p;
}

function seatsOf(s: HandState): number[] {
  return s.players.map((p) => p.seat);
}

export function startHand(config: HandConfig): HandState {
  const players = [...config.players].sort((a, b) => a.seat - b.seat);
  if (players.length < 2) throw new Error('Need at least 2 players');
  if (new Set(players.map((p) => p.seat)).size !== players.length) throw new Error('Duplicate seat');
  if (!(config.bb > 0)) throw new Error('Big blind must be more than 0');
  if (config.sb < 0 || config.ante < 0) throw new Error('Blinds and ante cannot be negative');
  for (const p of players) {
    if (!(p.stack > 0)) throw new Error(`Seat ${p.seat} has no chips`);
  }
  const seats = players.map((p) => p.seat);
  const { sb: sbSeat, bb: bbSeat } = blindSeats(seats, config.button);
  const labels = positionLabels(seats, config.button);

  const s: HandState = {
    config,
    players: players.map((p) => ({
      seat: p.seat,
      name: p.name,
      position: labels[p.seat],
      startStack: p.stack,
      stack: p.stack,
      committed: 0,
      total: 0,
      dead: 0,
      folded: false,
      allIn: false,
      acted: false,
      actedAtBet: 0,
    })),
    button: config.button,
    sbSeat,
    bbSeat,
    street: 'preflop',
    phase: 'betting',
    currentBet: config.bb,
    minRaise: config.bb,
    toAct: null,
    deadMoney: 0,
    posts: [],
    log: [],
  };

  const pay = (p: PlayerState, want: number) => {
    const x = Math.min(want, p.stack);
    p.stack -= x;
    if (p.stack === 0) p.allIn = true;
    return x;
  };

  // Per-player antes come out first.
  if (config.anteMode === 'each' && config.ante > 0) {
    for (const p of s.players) {
      const x = pay(p, config.ante);
      p.total += x;
      if (x > 0) s.posts.push({ seat: p.seat, kind: 'ante', amount: x });
    }
  }
  // Blinds.
  const postBlind = (seat: number, amount: number, kind: 'sb' | 'bb') => {
    if (amount <= 0) return;
    const p = getPlayer(s, seat);
    const x = pay(p, amount);
    p.committed += x;
    p.total += x;
    if (x > 0) s.posts.push({ seat, kind, amount: x });
  };
  postBlind(sbSeat, config.sb, 'sb');
  postBlind(bbSeat, config.bb, 'bb');
  // Big-blind ante: the blind is posted before the ante; the ante is dead money.
  if (config.anteMode === 'bb' && config.ante > 0) {
    const p = getPlayer(s, bbSeat);
    const x = pay(p, config.ante);
    p.dead += x;
    s.deadMoney += x;
    if (x > 0) s.posts.push({ seat: bbSeat, kind: 'ante', amount: x });
  }

  // First to act preflop: left of the big blind (heads-up that is the button).
  findNextOrEndRound(s, bbSeat);
  return s;
}

/** Can anyone other than `p` still put chips in? */
function othersCanRespond(s: HandState, p: PlayerState): boolean {
  return s.players.some((o) => o !== p && !o.folded && !o.allIn);
}

function needsToAct(s: HandState, p: PlayerState): boolean {
  if (p.folded || p.allIn) return false;
  if (p.committed < s.currentBet) return true;
  if (p.acted) return false;
  return othersCanRespond(s, p);
}

function liveCount(s: HandState): number {
  return s.players.filter((p) => !p.folded).length;
}

/** After `lastSeat` acted (or posted), find who acts next, or close the betting round. */
function findNextOrEndRound(s: HandState, lastSeat: number) {
  if (liveCount(s) === 1) {
    s.phase = 'done';
    s.toAct = null;
    return;
  }
  for (const seat of clockwiseFrom(seatsOf(s), lastSeat)) {
    if (needsToAct(s, getPlayer(s, seat))) {
      s.toAct = seat;
      return;
    }
  }
  endRound(s);
}

function endRound(s: HandState) {
  const canStillBet = s.players.filter((p) => !p.folded && !p.allIn).length;
  if (s.street === 'river' || canStillBet <= 1) {
    s.phase = 'showdown';
    s.toAct = null;
    return;
  }
  s.street = STREETS[STREETS.indexOf(s.street) + 1];
  s.currentBet = 0;
  s.minRaise = s.config.bb;
  for (const p of s.players) {
    p.committed = 0;
    p.acted = false;
    p.actedAtBet = 0;
  }
  // First to act after the flop: first player still in, left of the button.
  findNextOrEndRound(s, s.button);
}

function canPlayerRaise(s: HandState, p: PlayerState): boolean {
  const toCall = s.currentBet - p.committed;
  if (p.stack <= toCall) return false; // can only call (all-in) or fold
  if (!othersCanRespond(s, p)) return false; // nobody left to raise against
  if (!p.acted) return true;
  // Already acted: betting is reopened only by at least a full raise since then.
  return s.currentBet - p.actedAtBet >= s.minRaise;
}

export interface LegalActions {
  seat: number;
  /** Chips needed to call (capped at the player's stack). 0 means they can check. */
  toCall: number;
  canCheck: boolean;
  canCall: boolean;
  callIsAllIn: boolean;
  /** No bet yet on this street: aggressive action is a "bet". */
  isBet: boolean;
  canBetOrRaise: boolean;
  /** Smallest legal "to" amount for a bet/raise (or all-in if that is less). */
  minTo: number;
  /** All-in "to" amount. */
  maxTo: number;
  currentBet: number;
  committed: number;
  stack: number;
}

export function legalActions(s: HandState): LegalActions | null {
  if (s.phase !== 'betting' || s.toAct == null) return null;
  const p = getPlayer(s, s.toAct);
  const owed = Math.max(0, s.currentBet - p.committed);
  const toCall = Math.min(owed, p.stack);
  const maxTo = p.committed + p.stack;
  const canBetOrRaise = canPlayerRaise(s, p);
  return {
    seat: p.seat,
    toCall,
    canCheck: owed === 0,
    canCall: owed > 0,
    callIsAllIn: owed > 0 && toCall === p.stack,
    isBet: s.currentBet === 0,
    canBetOrRaise,
    minTo: Math.min(s.currentBet + s.minRaise, maxTo),
    maxTo,
    currentBet: s.currentBet,
    committed: p.committed,
    stack: p.stack,
  };
}

export function applyAction(state: HandState, action: Action): HandState {
  if (state.phase !== 'betting' || state.toAct == null) {
    throw new IllegalActionError('Betting is over for this hand');
  }
  if (action.seat !== state.toAct) {
    throw new IllegalActionError(`It is seat ${state.toAct}'s turn, not seat ${action.seat}'s`);
  }
  const s = cloneState(state);
  const p = getPlayer(s, action.seat);
  const owed = Math.max(0, s.currentBet - p.committed);
  const before = p.committed;

  const put = (x: number) => {
    p.stack -= x;
    p.committed += x;
    p.total += x;
    if (p.stack === 0) p.allIn = true;
  };

  let kind = action.kind;
  if (kind === 'call' && owed === 0) kind = 'check';

  switch (kind) {
    case 'fold':
      p.folded = true;
      break;
    case 'check':
      if (owed > 0) throw new IllegalActionError('Cannot check when facing a bet');
      break;
    case 'call':
      put(Math.min(owed, p.stack));
      break;
    case 'bet':
    case 'raise': {
      if (action.to == null || !Number.isFinite(action.to)) {
        throw new IllegalActionError('Bet amount missing');
      }
      const maxTo = p.committed + p.stack;
      let to = Math.round(Math.min(action.to, maxTo));
      if (to <= s.currentBet) {
        if (to === maxTo && owed > 0) {
          // All-in for no more than the current bet is just a call.
          kind = 'call';
          put(p.stack);
          break;
        }
        throw new IllegalActionError(
          s.currentBet === 0 ? 'Bet must be more than 0' : 'Raise must be more than the current bet',
        );
      }
      if (!canPlayerRaise(s, p)) {
        throw new IllegalActionError('Raising is not allowed here (only call or fold)');
      }
      kind = s.currentBet === 0 ? 'bet' : 'raise';
      const raiseSize = to - s.currentBet;
      if (raiseSize >= s.minRaise) s.minRaise = raiseSize; // full raise; smaller is an incomplete all-in
      s.currentBet = to;
      put(to - p.committed);
      to = p.committed;
      break;
    }
    default:
      throw new IllegalActionError(`Unknown action ${String(kind)}`);
  }

  p.acted = true;
  p.actedAtBet = s.currentBet;
  s.log.push({
    seat: p.seat,
    kind,
    street: s.street,
    to: p.committed,
    amount: p.committed - before,
    allIn: p.allIn && kind !== 'fold' && kind !== 'check',
  });
  findNextOrEndRound(s, p.seat);
  return s;
}

/** Rebuild the state from the setup and a list of actions. */
export function replay(config: HandConfig, actions: Action[]): HandState {
  let s = startHand(config);
  for (const a of actions) s = applyAction(s, a);
  return s;
}

/** All chips in the middle (including bets on the current street). */
export function potSize(s: HandState): number {
  return s.players.reduce((sum, p) => sum + p.total, s.deadMoney);
}

export function pots(s: HandState): Pot[] {
  return computePots(
    s.players.map((p) => ({ seat: p.seat, total: p.total, folded: p.folded })),
    s.deadMoney,
  );
}

/**
 * Actions that move the turn to `target` by having everyone in between fold (if facing a bet)
 * or check. Returns null if `target` won't get to act on this street that way.
 */
export function fastForwardTo(state: HandState, target: number): Action[] | null {
  if (state.phase !== 'betting' || state.toAct == null) return null;
  const street = state.street;
  const out: Action[] = [];
  let s = state;
  for (let guard = 0; guard < 32; guard++) {
    if (s.phase !== 'betting' || s.street !== street || s.toAct == null) return null;
    if (s.toAct === target) return out;
    const p = getPlayer(s, s.toAct);
    const a: Action = { seat: p.seat, kind: p.committed < s.currentBet ? 'fold' : 'check' };
    out.push(a);
    s = applyAction(s, a);
  }
  return null;
}

/** Players still in the hand (not folded). */
export function livePlayers(s: HandState): PlayerState[] {
  return s.players.filter((p) => !p.folded);
}

/** Seats of the player's most recent action on the current street, for display. */
export function lastActionOnStreet(s: HandState, seat: number): LoggedAction | undefined {
  for (let i = s.log.length - 1; i >= 0; i--) {
    const a = s.log[i];
    if (a.street !== s.street) break;
    if (a.seat === seat) return a;
  }
  return undefined;
}
