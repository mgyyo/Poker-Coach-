import { useEffect, useMemo, useState } from 'react';
import type { Session } from '../app/types';
import { HERO_KEY, type PlayerStats, loosenessOf, playerKey } from '../app/stats';
import { type Advice, advise } from '../poker/advice';
import type { Card } from '../poker/cards';
import { BOARD_SIZE, type HandState, getPlayer, legalActions, potSize } from '../poker/engine';
import { type DrawInfo, analyzeDraws, effectiveStack, mRatio, potOddsText, requiredEquity, spr } from '../poker/odds';
import { handPercentile } from '../poker/ranges';
import type { CoachResult } from './analyze';
import { requestAnalysis } from './client';

export interface CoachView {
  /** Why there's no help right now, if so. */
  blocked: 'no-cards' | 'not-in-hand' | null;
  /** Win chance vs their likely hands (null while working it out). */
  result: CoachResult | null;
  advice: Advice | null;
  /** Thinking about advice (waiting for the simulation). */
  thinking: boolean;
  draws: DrawInfo | null;
  need: number | null;
  potOdds: string;
  toCall: number;
  pot: number;
  effBB: number;
  spr: number;
  m: number | null;
  heroPct: number | null;
  boardMissing: boolean;
  heroTurn: boolean;
  /** Board cards showing on this street. */
  board: Card[];
}

export function statsFor(stats: Map<string, PlayerStats>, session: Session, seat: number, name: string) {
  return stats.get(playerKey(session.id, seat, name, session.heroSeat));
}

export function heroStats(stats: Map<string, PlayerStats>) {
  return stats.get(HERO_KEY);
}

/** Everything the coach knows about your situation right now. */
export function useCoach(session: Session, state: HandState, stats: Map<string, PlayerStats>): CoachView | null {
  const h = session.current!;
  const hero = session.heroSeat;
  const me = state.players.find((p) => p.seat === hero);
  const board: Card[] = useMemo(
    () => h.board.slice(0, state.phase === 'showdown' ? 5 : BOARD_SIZE[state.street]),
    [h.board, state.phase, state.street],
  );
  const live = state.players.filter((p) => !p.folded && p.seat !== hero);
  const looseness: Record<number, number> = {};
  for (const p of live) looseness[p.seat] = loosenessOf(statsFor(stats, session, p.seat, p.name));
  const looseKey = live.map((p) => `${p.seat}:${looseness[p.seat].toFixed(2)}`).join(',');
  const canHelp = !!me && !me.folded && h.heroCards.length === 2 && state.phase === 'betting';
  const key = canHelp ? `${h.id}|${h.actions.length}|${board.join('')}|${h.heroCards.join('')}|${looseKey}` : '';

  const [res, setRes] = useState<{ key: string; r: CoachResult } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    requestAnalysis({
      config: h.config,
      actions: h.actions,
      heroSeat: hero,
      heroCards: h.heroCards,
      board,
      looseness,
      iterations: live.length >= 4 ? 4000 : 6000,
    }).then((r) => {
      if (alive) setRes({ key, r });
    });
    return () => {
      alive = false;
    };
    // `key` captures everything the request depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!me) return null;
  if (me.folded) return null;
  const base = {
    result: null,
    advice: null,
    thinking: false,
    draws: null,
    need: null,
    potOdds: '',
    toCall: 0,
    pot: potSize(state),
    effBB: 0,
    spr: 0,
    m: null,
    heroPct: null,
    boardMissing: false,
    heroTurn: state.toAct === hero,
    board,
  };
  if (h.heroCards.length !== 2) return { ...base, blocked: 'no-cards' };

  const result = res && res.key === key ? res.r : null;
  const la = legalActions(state);
  const heroTurn = !!la && la.seat === hero;
  const toCall = heroTurn ? la!.toCall : Math.max(0, Math.min(state.currentBet - me.committed, me.stack));
  const pot = potSize(state);
  const draws = analyzeDraws(h.heroCards, board);
  const eff = effectiveStack(state, hero);
  const bb = state.config.bb;
  const advice = heroTurn
    ? advise({ state, heroSeat: hero, heroCards: h.heroCards, equity: result?.equity.equity ?? null, draws })
    : null;
  const m =
    session.gameType === 'tournament'
      ? mRatio(me.startStack, state.config.sb, bb, state.config.ante, state.config.anteMode, state.players.length)
      : null;
  return {
    blocked: null,
    result,
    advice,
    thinking: heroTurn && !advice && !result,
    draws,
    // Before the flop the price to call matters less (others may still act, more cards to come).
    need: toCall > 0 && state.street !== 'preflop' ? requiredEquity(pot, toCall) : null,
    potOdds: potOddsText(pot, toCall),
    toCall,
    pot,
    effBB: eff / bb,
    spr: state.street === 'preflop' ? 0 : spr(eff, pot),
    m,
    heroPct: handPercentile(h.heroCards[0], h.heroCards[1]),
    boardMissing: board.length < BOARD_SIZE[state.street],
    heroTurn,
    board,
  };
}

export function nameOf(state: HandState, seat: number, heroSeat: number): string {
  return seat === heroSeat ? 'You' : getPlayer(state, seat).name;
}
