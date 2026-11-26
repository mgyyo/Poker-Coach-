import type { Card } from '../poker/cards';
import type { Action, HandConfig, LoggedAction, Post } from '../poker/engine';
import type { Pot } from '../poker/pots';
import type { SeatInfo, TableSettings } from '../poker/table';

export type GameType = 'cash' | 'tournament';

/** A hand being played right now. Everything else is rebuilt from config + actions. */
export interface HandInProgress {
  id: string;
  number: number;
  startedAt: number;
  config: HandConfig;
  actions: Action[];
  heroCards: Card[];
  board: Card[];
  /** Cards other players showed at showdown. */
  shown: Record<number, Card[]>;
  /** Winners picked by hand for each pot (used when cards aren't known). */
  manualWinners: (number[] | null)[];
}

export interface LastHandSummary {
  number: number;
  heroNet: number | null;
  text: string;
}

/** A playing session at one table. */
export interface Session {
  id: string;
  name: string;
  gameType: GameType;
  createdAt: number;
  updatedAt: number;
  endedAt?: number;
  tableSize: number;
  heroSeat: number;
  /** Stack everyone started with (used for quick rebuys). */
  startingStack: number;
  seats: SeatInfo[];
  button: number;
  settings: TableSettings;
  handCount: number;
  current: HandInProgress | null;
  lastResult: LastHandSummary | null;
}

/** A finished hand, saved to history. */
export interface HandRecord {
  id: string;
  sessionId: string;
  number: number;
  startedAt: number;
  endedAt: number;
  gameType: GameType;
  heroSeat: number;
  config: HandConfig;
  actions: Action[];
  log: LoggedAction[];
  posts: Post[];
  heroCards: Card[];
  board: Card[];
  shown: Record<number, Card[]>;
  pots: Pot[];
  winners: number[][];
  payouts: Record<number, number>;
  net: Record<number, number>;
  finalStacks: Record<number, number>;
  /** Hero's win/loss this hand, or null if hero wasn't dealt in. */
  heroNet: number | null;
  /** Hand ended with a showdown (vs. everyone folding). */
  showdown: boolean;
}
