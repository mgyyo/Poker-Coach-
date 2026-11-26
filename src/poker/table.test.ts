import { describe, expect, it } from 'vitest';
import { applyResult, buildHandConfig, buttonFor, dealtInSeats, type SeatInfo } from './table';
import { formatBB, formatChips, formatNet, keypadInput, parseAmount } from './format';
import { positionLabels } from './positions';

function seats(spec: Array<number | 'empty' | 'out'>): SeatInfo[] {
  return spec.map((x, i) => ({
    seat: i + 1,
    name: `P${i + 1}`,
    stack: typeof x === 'number' ? x : 1000,
    empty: x === 'empty',
    sittingOut: x === 'out',
  }));
}

describe('table between hands', () => {
  it('deals in only seated players with chips', () => {
    const t = seats([1000, 'empty', 0, 'out', 500]);
    expect(dealtInSeats(t).map((s) => s.seat)).toEqual([1, 5]);
  });

  it('moves the button to the next player, skipping empty and broke seats', () => {
    const t = seats([1000, 'empty', 0, 1000, 'out', 1000]);
    expect(buttonFor(t, 1, true)).toBe(4);
    expect(buttonFor(t, 4, true)).toBe(6);
    expect(buttonFor(t, 6, true)).toBe(1);
  });

  it('keeps the button if that seat is playing, otherwise moves it on', () => {
    const t = seats([1000, 'empty', 1000]);
    expect(buttonFor(t, 1, false)).toBe(1);
    expect(buttonFor(t, 2, false)).toBe(3);
  });

  it('builds a hand from the table', () => {
    const t = seats([1000, 'empty', 800, 0, 1200]);
    const c = buildHandConfig(t, 2, { sb: 5, bb: 10, ante: 0, anteMode: 'none' });
    expect(c.players.map((p) => p.seat)).toEqual([1, 3, 5]);
    expect(c.button).toBe(3);
    expect(() => buildHandConfig(seats([1000, 'empty']), 1, { sb: 5, bb: 10, ante: 0, anteMode: 'none' })).toThrow();
  });

  it('applies the hand result to stacks', () => {
    const t = applyResult(seats([1000, 1000, 1000]), { 1: 1500, 3: 500 });
    expect(t.map((s) => s.stack)).toEqual([1500, 1000, 500]);
  });
});

describe('positions', () => {
  it('names 9-handed positions', () => {
    const p = positionLabels([1, 2, 3, 4, 5, 6, 7, 8, 9], 9);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => p[s])).toEqual([
      'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN',
    ]);
  });
  it('names 3-handed and heads-up positions', () => {
    expect(positionLabels([1, 2, 3], 2)).toEqual({ 2: 'BTN', 3: 'SB', 1: 'BB' });
    expect(positionLabels([4, 7], 7)).toEqual({ 7: 'BTN', 4: 'BB' });
  });
});

describe('number formatting', () => {
  it('shortens big numbers without rounding up', () => {
    expect(formatChips(950)).toBe('950');
    expect(formatChips(9999)).toBe('9,999');
    expect(formatChips(12_560)).toBe('12,560');
    expect(formatChips(99_999)).toBe('99,999');
    expect(formatChips(125_590)).toBe('125.5K');
    expect(formatChips(250_000)).toBe('250K');
    expect(formatChips(1_259_000)).toBe('1.25M');
    expect(formatChips(3_100_000_000)).toBe('3.1B');
    expect(formatNet(1500)).toBe('+1,500');
    expect(formatNet(-300)).toBe('-300');
  });
  it('shows big blinds', () => {
    expect(formatBB(2500, 100)).toBe('25 BB');
    expect(formatBB(1250, 100)).toBe('12.5 BB');
  });
  it('reads typed amounts with K/M shortcuts', () => {
    expect(parseAmount('1500')).toBe(1500);
    expect(parseAmount('2.5K')).toBe(2500);
    expect(parseAmount('1.25m')).toBe(1_250_000);
    expect(parseAmount('1,000')).toBe(1000);
    expect(parseAmount('')).toBe(null);
    expect(parseAmount('.')).toBe(null);
    expect(parseAmount('K')).toBe(null);
    expect(parseAmount('1.2.3')).toBe(null);
    expect(parseAmount('2B')).toBe(2_000_000_000);
  });
  it('reads amounts in big blinds', () => {
    expect(parseAmount('2.5BB', 200)).toBe(500);
    expect(parseAmount('3bb', 100)).toBe(300);
    expect(parseAmount('3BB')).toBe(null);
  });
  it('keypad typing rules', () => {
    const type = (...keys: string[]) => keys.reduce(keypadInput, '');
    expect(type('2', '.', '5', 'K')).toBe('2.5K');
    expect(type('2', 'K', '5')).toBe('2K'); // nothing after a suffix
    expect(type('K')).toBe('');
    expect(type('1', '.', '.', '5')).toBe('1.5');
    expect(type('3', 'BB', '⌫')).toBe('3');
    expect(type('0', '5')).toBe('5');
    expect(type('1', '00', '⌫')).toBe('10');
  });
});
