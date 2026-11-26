/**
 * Position names for the players dealt into a hand.
 *
 * `seats` are the seat numbers dealt in, in clockwise order (ascending seat numbers wrap around).
 * Heads-up: the button is also the small blind.
 */

/** Names for the seats between the big blind and the button, by how many there are. */
const MIDDLE_NAMES: Record<number, string[]> = {
  0: [],
  1: ['CO'],
  2: ['HJ', 'CO'],
  3: ['UTG', 'HJ', 'CO'],
  4: ['UTG', 'LJ', 'HJ', 'CO'],
  5: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO'],
  6: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'],
  7: ['UTG', 'UTG+1', 'UTG+2', 'UTG+3', 'LJ', 'HJ', 'CO'],
};

/** Seats in clockwise order starting with the seat after `fromSeat` (exclusive) and ending with it. */
export function clockwiseFrom(seats: number[], fromSeat: number): number[] {
  const sorted = [...seats].sort((a, b) => a - b);
  const after = sorted.filter((s) => s > fromSeat);
  const before = sorted.filter((s) => s <= fromSeat);
  return [...after, ...before];
}

/** Next seat clockwise after `fromSeat` among `seats`. */
export function nextSeat(seats: number[], fromSeat: number): number {
  const order = clockwiseFrom(seats, fromSeat);
  if (order.length === 0) throw new Error('No seats');
  return order[0];
}

export interface BlindSeats {
  sb: number;
  bb: number;
}

export function blindSeats(seats: number[], button: number): BlindSeats {
  if (seats.length < 2) throw new Error('Need at least 2 players');
  if (!seats.includes(button)) throw new Error('Button must be on a player in the hand');
  if (seats.length === 2) {
    return { sb: button, bb: nextSeat(seats, button) };
  }
  const sb = nextSeat(seats, button);
  return { sb, bb: nextSeat(seats, sb) };
}

/** Map of seat -> position label, e.g. { 3: 'BTN', 4: 'SB', 5: 'BB', 1: 'UTG', ... }. */
export function positionLabels(seats: number[], button: number): Record<number, string> {
  const out: Record<number, string> = {};
  if (seats.length === 2) {
    const { sb, bb } = blindSeats(seats, button);
    out[sb] = 'BTN';
    out[bb] = 'BB';
    return out;
  }
  // Order starting at the button: BTN, SB, BB, then the others.
  const order = [button, ...clockwiseFrom(seats, button).filter((s) => s !== button)];
  out[order[0]] = 'BTN';
  out[order[1]] = 'SB';
  out[order[2]] = 'BB';
  const middle = order.slice(3);
  const names = MIDDLE_NAMES[middle.length] ?? middle.map((_, i) => (i === 0 ? 'UTG' : `UTG+${i}`));
  middle.forEach((s, i) => (out[s] = names[i]));
  return out;
}
