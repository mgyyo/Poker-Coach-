/** The heavy part of the coach: estimate opponents' hands and simulate win chances. */
import { type Card, cardToInt } from '../poker/cards';
import { type Action, type HandConfig, replay } from '../poker/engine';
import { type EquityResult, equityVsRanges } from '../poker/equity';
import { rangeSize, readOpponents, topRange } from '../poker/ranges';

export interface CoachRequest {
  id: number;
  config: HandConfig;
  actions: Action[];
  heroSeat: number;
  heroCards: Card[];
  /** Board cards showing on this street. */
  board: Card[];
  /** How loose each opponent plays (by seat); missing = default guess. */
  looseness: Record<number, number>;
  iterations: number;
}

export interface OpponentSummary {
  seat: number;
  /** What they did before the flop, e.g. "raised first in from CO". */
  label: string;
  /** Their likely hands as a share of all hands (0..100) after everything they did. */
  rangePct: number;
  /** After-the-flop actions, e.g. ["flop: bet"]. */
  postflop: string[];
}

export interface CoachResult {
  id: number;
  /** Who the win chance is measured against, in words. */
  basis: string;
  /** Against the hands they likely have. */
  equity: EquityResult;
  /** Against completely random hands (for comparison). */
  equityRandom: number;
  opponents: OpponentSummary[];
}

export function analyze(req: CoachRequest): CoachResult {
  const s = replay(req.config, req.actions);
  const hero = req.heroCards.map(cardToInt);
  const board = req.board.map(cardToInt);
  const reads = readOpponents(s, req.heroSeat, hero, board, req.looseness);
  // Before the flop, players who haven't put chips in yet will usually fold: measure against
  // the players who have (or one random hand if nobody has).
  let against = reads.map((r) => r.range);
  let basis = 'against the hands they likely have';
  if (s.street === 'preflop') {
    const entered = new Set(
      s.log
        .filter((a) => a.street === 'preflop' && a.seat !== req.heroSeat && (a.kind === 'call' || a.kind === 'raise' || a.kind === 'bet'))
        .map((a) => a.seat),
    );
    const inPot = reads.filter((r) => entered.has(r.seat));
    if (inPot.length > 0) {
      against = inPot.map((r) => r.range);
      basis = `against the ${inPot.length === 1 ? 'player' : `${inPot.length} players`} who put chips in`;
    } else {
      against = [topRange(100)];
      basis = 'against one random hand';
    }
  }
  const equity = equityVsRanges(hero, board, against, req.iterations);
  const equityRandom = equityVsRanges(
    hero,
    board,
    against.map(() => topRange(100)),
    Math.round(req.iterations / 2),
  ).equity;
  return {
    id: req.id,
    basis,
    equity,
    equityRandom,
    opponents: reads.map((r) => ({
      seat: r.seat,
      label: r.preflop.label,
      rangePct: rangeSize(r.range),
      postflop: r.postflop,
    })),
  };
}
