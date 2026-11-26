/** Chip amounts: exact up to 100,000 (e.g. 12,560), then short: 125.5K, 1.25M, 3.1B. */
export function formatChips(n: number): string {
  const neg = n < 0;
  const a = Math.abs(n);
  let out: string;
  if (a < 100_000) out = Math.round(a).toLocaleString('en-US');
  else if (a < 1_000_000) out = trim(a / 1_000, 1) + 'K';
  else if (a < 1_000_000_000) out = trim(a / 1_000_000, 2) + 'M';
  else out = trim(a / 1_000_000_000, 2) + 'B';
  return (neg ? '-' : '') + out;
}

function trim(x: number, digits: number): string {
  // Round down so we never show more chips than there are.
  const f = Math.pow(10, digits);
  return (Math.floor(x * f + 1e-9) / f).toString();
}

/** With a + sign for winnings: +1,250 / -300 / 0. */
export function formatNet(n: number): string {
  return (n > 0 ? '+' : '') + formatChips(n);
}

/** Exact amount with thousands separators. */
export function formatExact(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** Amount in big blinds, e.g. "12.5 BB". */
export function formatBB(n: number, bb: number): string {
  if (!(bb > 0)) return '';
  const x = n / bb;
  const s = x >= 100 ? Math.round(x).toString() : (Math.round(x * 10) / 10).toString();
  return `${s} BB`;
}

/**
 * Parse what was typed on the amount keypad: digits, optional decimal point, optional suffix:
 * K (thousand), M (million), B (billion) or BB (big blinds, needs `bb`).
 * Returns a whole number of chips, or null if it doesn't make sense.
 */
export function parseAmount(text: string, bb?: number): number | null {
  const t = text.trim().toUpperCase().replace(/,/g, '');
  const m = /^(\d*\.?\d*)(BB|K|M|B)?$/.exec(t);
  if (!m || m[1] === '' || m[1] === '.') return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const suffix = m[2] ?? '';
  if (suffix === 'BB' && !(bb && bb > 0)) return null;
  const mult =
    suffix === 'BB' ? bb! : suffix === 'K' ? 1e3 : suffix === 'M' ? 1e6 : suffix === 'B' ? 1e9 : 1;
  return Math.round(base * mult);
}

/** Apply one keypad press to the typed text. */
export function keypadInput(text: string, key: string): string {
  if (key === '⌫') return text.endsWith('BB') ? text.slice(0, -2) : text.slice(0, -1);
  if (/(BB|K|M|B)$/.test(text)) return text; // suffix already typed: only delete works
  if (key === 'K' || key === 'M' || key === 'B' || key === 'BB') {
    return text === '' || text === '.' ? text : text + key;
  }
  if (key === '.' && text.includes('.')) return text;
  if (text.replace('.', '').length >= 12) return text;
  if (text === '0' && key !== '.') return key === '00' || key === '000' ? text : key;
  return text + key;
}
