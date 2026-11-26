import type { AnteMode, HandConfig } from './engine';
import { clockwiseFrom } from './positions';

/** One seat at the table between hands. */
export interface SeatInfo {
  seat: number;
  name: string;
  stack: number;
  /** Nobody sitting here. */
  empty: boolean;
  /** Sitting at the table but not being dealt in. */
  sittingOut: boolean;
}

export interface TableSettings {
  sb: number;
  bb: number;
  ante: number;
  anteMode: AnteMode;
}

/** Seats that get dealt into the next hand. */
export function dealtInSeats(seats: SeatInfo[]): SeatInfo[] {
  return seats.filter((s) => !s.empty && !s.sittingOut && s.stack > 0);
}

/**
 * The button for the next hand: `current` if that seat is dealt in, otherwise the next dealt-in
 * seat clockwise. Use `advance` to move it one player along (after a hand).
 */
export function buttonFor(seats: SeatInfo[], current: number, advance: boolean): number {
  const live = dealtInSeats(seats).map((s) => s.seat);
  if (live.length === 0) return current;
  if (!advance && live.includes(current)) return current;
  return clockwiseFrom(live, current)[0];
}

/** Build the setup for the next hand from the table. */
export function buildHandConfig(
  seats: SeatInfo[],
  button: number,
  settings: TableSettings,
): HandConfig {
  const players = dealtInSeats(seats).map((s) => ({ seat: s.seat, name: s.name, stack: s.stack }));
  if (players.length < 2) throw new Error('Need at least 2 players with chips to deal a hand');
  return {
    players,
    button: buttonFor(seats, button, false),
    sb: settings.sb,
    bb: settings.bb,
    ante: settings.ante,
    anteMode: settings.anteMode,
  };
}

/** Apply a finished hand's stacks to the table. */
export function applyResult(seats: SeatInfo[], finalStacks: Record<number, number>): SeatInfo[] {
  return seats.map((s) => (s.seat in finalStacks ? { ...s, stack: finalStacks[s.seat] } : s));
}
