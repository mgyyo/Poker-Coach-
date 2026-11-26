/**
 * Player statistics from saved hands.
 *
 * Players are recognised by name. Unnamed seats ("Seat 4") are only tracked within their own
 * session, since a different person may sit there next time. You are tracked as "hero".
 */
import { DEFAULT_LOOSENESS } from '../poker/ranges';
import type { HandRecord } from './types';

export interface PlayerStats {
  key: string;
  name: string;
  /** Hands dealt in. */
  hands: number;
  /** Hands where they put money in voluntarily before the flop (call or raise). */
  vpip: number;
  /** Hands where they raised before the flop. */
  pfr: number;
  /** Times they faced exactly one raise before the flop, and times they re-raised it. */
  threeBetChances: number;
  threeBets: number;
  /** After the flop: bets + raises, and calls. */
  aggressive: number;
  calls: number;
}

export const HERO_KEY = 'hero';

export function isDefaultName(name: string): boolean {
  return /^Seat \d+$/.test(name.trim()) || name.trim() === '';
}

export function playerKey(sessionId: string, seat: number, name: string, heroSeat: number): string {
  if (seat === heroSeat) return HERO_KEY;
  return isDefaultName(name) ? `${sessionId}#${seat}` : `name:${name.trim().toLowerCase()}`;
}

function blank(key: string, name: string): PlayerStats {
  return { key, name, hands: 0, vpip: 0, pfr: 0, threeBetChances: 0, threeBets: 0, aggressive: 0, calls: 0 };
}

/** Add one hand's actions into `map`. */
export function addHand(map: Map<string, PlayerStats>, h: HandRecord) {
  const keyOf = new Map<number, string>();
  for (const p of h.config.players) {
    const key = playerKey(h.sessionId, p.seat, p.name, h.heroSeat);
    keyOf.set(p.seat, key);
    const st = map.get(key) ?? blank(key, p.seat === h.heroSeat ? 'You' : p.name);
    st.hands++;
    map.set(key, st);
  }
  const vpip = new Set<number>();
  const pfr = new Set<number>();
  let raises = 0;
  for (const a of h.log) {
    const st = map.get(keyOf.get(a.seat)!);
    if (!st) continue;
    if (a.street === 'preflop') {
      if (raises === 1 && a.kind !== 'check') {
        st.threeBetChances++;
        if (a.kind === 'raise') st.threeBets++;
      }
      if (a.kind === 'call' || a.kind === 'raise' || a.kind === 'bet') vpip.add(a.seat);
      if (a.kind === 'raise' || a.kind === 'bet') {
        pfr.add(a.seat);
        raises++;
      }
    } else if (a.kind === 'bet' || a.kind === 'raise') st.aggressive++;
    else if (a.kind === 'call') st.calls++;
  }
  for (const seat of vpip) map.get(keyOf.get(seat)!)!.vpip++;
  for (const seat of pfr) map.get(keyOf.get(seat)!)!.pfr++;
}

export function computeStats(hands: HandRecord[]): Map<string, PlayerStats> {
  const map = new Map<string, PlayerStats>();
  for (const h of [...hands].sort((a, b) => a.endedAt - b.endedAt)) addHand(map, h);
  return map;
}

export const pct = (n: number, d: number) => (d > 0 ? Math.round((100 * n) / d) : 0);
export const vpipPct = (s: PlayerStats) => pct(s.vpip, s.hands);
export const pfrPct = (s: PlayerStats) => pct(s.pfr, s.hands);
export const threeBetPct = (s: PlayerStats) => pct(s.threeBets, s.threeBetChances);
/** Aggression factor: (bets + raises) / calls after the flop. */
export const aggression = (s: PlayerStats) => (s.calls > 0 ? s.aggressive / s.calls : s.aggressive > 0 ? 9 : 0);

/** Hands needed before we trust the numbers enough to label a player. */
export const MIN_HANDS_FOR_TYPE = 12;

/** e.g. "Loose-passive" (calls a lot), "Tight-aggressive" (solid). Null until enough hands. */
export function playerType(s: PlayerStats): { label: string; tip: string } | null {
  if (s.hands < MIN_HANDS_FOR_TYPE) return null;
  const v = vpipPct(s);
  const p = pfrPct(s);
  const loose = v >= 32;
  const tight = v < 20;
  const aggressive = v > 0 && p / v >= 0.5;
  const style = tight ? 'Tight' : loose ? 'Loose' : 'Medium';
  const mode = aggressive ? 'aggressive' : 'passive';
  const tips: Record<string, string> = {
    'Loose-passive': 'Plays lots of hands and calls too much. Bet your good hands for value; don\'t bluff.',
    'Loose-aggressive': 'Plays lots of hands and raises often. Call down lighter; let them bluff.',
    'Tight-passive': 'Plays few hands and rarely raises. When they bet or raise, believe them.',
    'Tight-aggressive': 'Solid player. Avoid big pots without a strong hand.',
    'Medium-passive': 'Calls more than raises. Value-bet, bluff less.',
    'Medium-aggressive': 'Fairly standard. Respect their raises.',
  };
  const label = `${style}-${mode}`;
  return { label, tip: tips[label] };
}

/**
 * How much wider than a solid player this player plays (used to estimate their hands).
 * Blends the default guess with their real numbers as more hands come in.
 */
export function loosenessOf(s: PlayerStats | undefined): number {
  if (!s || s.hands < 5) return DEFAULT_LOOSENESS;
  const measured = Math.min(2.8, Math.max(0.5, vpipPct(s) / 22));
  const w = Math.min(1, s.hands / 40);
  return DEFAULT_LOOSENESS * (1 - w) + measured * w;
}

/** One-line summary, e.g. "VPIP 35% · PFR 8% · 40 hands". */
export function statsLine(s: PlayerStats): string {
  return `VPIP ${vpipPct(s)}% · PFR ${pfrPct(s)}% · ${s.hands} ${s.hands === 1 ? 'hand' : 'hands'}`;
}
