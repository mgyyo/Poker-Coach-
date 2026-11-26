/**
 * "What should I do?" — a suggested action for your turn, with a plain-English reason.
 *
 * Before the flop: starting-hand charts by position and stack size (push-or-fold when short).
 * After the flop: your win chance against the hands opponents likely have, compared with the
 * price of calling (pot odds). These are solid simple rules, not a perfect solver.
 */
import type { Card } from './cards';
import { type Action, type HandState, type LegalActions, getPlayer, legalActions, potSize } from './engine';
import { formatChips } from './format';
import { type DrawInfo, effectiveStack, requiredEquity } from './odds';
import { OPEN_PCT, classOf, handPercentile } from './ranges';

export type AdviceAction = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';

export interface Advice {
  action: AdviceAction;
  /** Bet/raise "to" amount (also set for all-in). */
  to?: number;
  /** Short instruction, e.g. "Raise to 250". */
  headline: string;
  /** Why, in one or two sentences. */
  reason: string;
  /** "close" when it's a near thing either way. */
  confidence: 'clear' | 'close';
}

export interface AdviceInput {
  state: HandState;
  heroSeat: number;
  heroCards: Card[];
  /** Win chance vs estimated ranges (0..1). Needed after the flop. */
  equity?: number | null;
  draws?: DrawInfo | null;
}

const pctText = (x: number) => `${Math.round(x * 100)}%`;

/** Round bets to tidy amounts (tenths of a big blind). */
function tidy(x: number, bb: number): number {
  const step = bb >= 10 ? bb / 10 : 1;
  return Math.max(step, Math.round(x / step) * step);
}

function clampTo(la: LegalActions, to: number): number {
  return Math.min(la.maxTo, Math.max(la.minTo, Math.round(to)));
}

function raiseOrAllIn(la: LegalActions, to: number, bb: number, allInShare = 0.45): { action: AdviceAction; to: number } {
  const t = clampTo(la, tidy(to, bb));
  // If the raise would use most of your chips anyway, just go all-in.
  if (t >= la.maxTo || t - la.committed >= allInShare * (la.stack)) return { action: 'allin', to: la.maxTo };
  return { action: la.isBet ? 'bet' : 'raise', to: t };
}

function headline(a: AdviceAction, to: number | undefined, la: LegalActions): string {
  switch (a) {
    case 'fold':
      return 'Fold';
    case 'check':
      return 'Check';
    case 'call':
      return la.callIsAllIn ? `Call all-in (${formatChips(la.toCall)})` : `Call ${formatChips(la.toCall)}`;
    case 'bet':
      return `Bet ${formatChips(to!)}`;
    case 'raise':
      return `Raise to ${formatChips(to!)}`;
    case 'allin':
      return `All-in (${formatChips(to!)})`;
  }
}

function make(la: LegalActions, action: AdviceAction, reason: string, to?: number, close = false): Advice {
  // Never suggest something the rules don't allow.
  if (action === 'check' && !la.canCheck) action = 'fold';
  if (action === 'call' && !la.canCall) action = 'check';
  if ((action === 'bet' || action === 'raise') && !la.canBetOrRaise) action = la.canCall ? 'call' : 'check';
  if (action === 'allin' && !la.canBetOrRaise) action = la.canCall ? 'call' : 'check';
  if (action === 'fold' && la.canCheck) action = 'check';
  return { action, to, headline: headline(action, to, la), reason, confidence: close ? 'close' : 'clear' };
}

interface PreflopContext {
  raises: number;
  limpers: number;
  callersSinceRaise: number;
  heroRaised: boolean;
  lastRaiser: number | null;
}

export function preflopContext(s: HandState, heroSeat: number): PreflopContext {
  const c: PreflopContext = { raises: 0, limpers: 0, callersSinceRaise: 0, heroRaised: false, lastRaiser: null };
  for (const a of s.log) {
    if (a.street !== 'preflop') break;
    if (a.kind === 'raise' || a.kind === 'bet') {
      c.raises++;
      c.callersSinceRaise = 0;
      c.lastRaiser = a.seat;
      if (a.seat === heroSeat) c.heroRaised = true;
    } else if (a.kind === 'call') {
      if (c.raises === 0) c.limpers++;
      else c.callersSinceRaise++;
    }
  }
  return c;
}

const LATE = new Set(['CO', 'BTN', 'SB']);

/** Push-or-fold ranges (top % of hands) for short stacks. */
function shovePct(effBB: number, late: boolean): number {
  if (effBB <= 5) return late ? 65 : 40;
  if (effBB <= 8) return late ? 45 : 25;
  return late ? 32 : 15;
}

function callShovePct(effBB: number): number {
  if (effBB <= 5) return 35;
  if (effBB <= 8) return 22;
  return 14;
}

const VALUE_3BET = new Set(['AA', 'KK', 'QQ', 'JJ', 'AKs', 'AKo', 'AQs']);
const VALUE_3BET_VS_LOOSE = new Set([...VALUE_3BET, 'TT', 'AQo', 'AJs', 'KQs']);
const VALUE_4BET = new Set(['AA', 'KK', 'QQ', 'AKs']);
const CALL_3BET = new Set(['JJ', 'TT', '99', 'AKo', 'AQs', 'AJs', 'KQs']);
const CALL_4BET = new Set(['QQ', 'JJ', 'AKs', 'AKo']);

function advisePreflop(inp: AdviceInput, la: LegalActions): Advice {
  const s = inp.state;
  const me = getPlayer(s, inp.heroSeat);
  const bb = s.config.bb;
  const [c1, c2] = inp.heroCards;
  const cls = classOf(c1, c2);
  const pct = handPercentile(c1, c2);
  const top = `${cls} is in the top ${Math.max(1, Math.round(pct))}% of starting hands`;
  const heads = s.players.length === 2;
  const pos = heads && me.position === 'BTN' ? 'SB' : me.position;
  const ctx = preflopContext(s, inp.heroSeat);
  const effBB = (effectiveStack(s, inp.heroSeat) + me.committed) / bb;
  const late = LATE.has(pos) || heads;

  // Short stack: push or fold.
  if (effBB <= 12 && ctx.raises <= 1) {
    if (ctx.raises === 0) {
      const p = shovePct(effBB, late);
      if (pct <= p) {
        return make(la, 'allin', `You have about ${Math.round(effBB)} big blinds — too short to raise and fold. ${top}, good enough to move all-in here.`, la.maxTo);
      }
      return make(la, 'fold', `With about ${Math.round(effBB)} big blinds you should go all-in or fold. ${top} — not strong enough from ${me.position}.`);
    }
    const p = callShovePct(effBB);
    if (pct <= p) {
      return make(la, la.canBetOrRaise ? 'allin' : 'call', `Short stack (${Math.round(effBB)} big blinds) facing a raise. ${top} — strong enough to put your chips in.`, la.maxTo);
    }
    return make(la, 'fold', `Short stack facing a raise: only play the top ${p}% of hands. ${top}.`);
  }

  if (ctx.raises === 0) {
    const open = heads ? 70 : (OPEN_PCT[pos] ?? 20);
    const want = ctx.limpers > 0 ? open * 0.8 : open;
    if (pct <= want) {
      const size = ctx.limpers > 0 ? (3 + ctx.limpers) * bb : (pos === 'SB' ? 3 : 2.5) * bb;
      const r = raiseOrAllIn(la, size, bb, 0.35);
      const why =
        ctx.limpers > 0
          ? `${top}. Raise to punish the ${ctx.limpers === 1 ? 'limper' : `${ctx.limpers} limpers`} and take control.`
          : `${top}. From ${me.position}, raise with the top ${want}% — this hand makes it.`;
      return make(la, r.action, why, r.to, pct > want * 0.85);
    }
    if (la.canCheck) return make(la, 'check', `${top}. Not worth raising — check and see a free flop.`);
    if (ctx.limpers > 0 && pct <= 32 && effBB >= 30) {
      return make(la, 'call', `${top}. Others just called, so it's cheap to see the flop with a hand that can make something big.`, undefined, true);
    }
    if (pos === 'SB' && la.toCall <= bb / 2 && pct <= 40) {
      return make(la, 'call', `${top}. It only costs half a big blind to see the flop.`, undefined, true);
    }
    return make(la, 'fold', `${top}. From ${me.position}, only raise the top ${Math.round(want)}% of hands — fold this one.`, undefined, pct <= want * 1.15);
  }

  if (ctx.raises === 1) {
    const opener = ctx.lastRaiser != null ? getPlayer(s, ctx.lastRaiser) : null;
    const openerLoose = opener ? (OPEN_PCT[opener.position] ?? 20) >= 28 : false;
    const raiseBB = s.currentBet / bb;
    const ip = me.position === 'BTN' || me.position === 'CO';
    const value = openerLoose ? VALUE_3BET_VS_LOOSE : VALUE_3BET;
    if (value.has(cls)) {
      const size = (ip ? 3 : 3.6) * s.currentBet + ctx.callersSinceRaise * s.currentBet;
      const r = raiseOrAllIn(la, size, bb, 0.35);
      return make(la, r.action, `${top}. Re-raise (3-bet) for value — you're ahead of most hands that raise.`, r.to);
    }
    let callPct = pos === 'BB' ? 32 : ip ? 17 : pos === 'SB' ? 9 : 11;
    if (raiseBB > 4) callPct *= 0.6;
    if (raiseBB > 6) callPct *= 0.6;
    const isPair = cls.length === 2;
    if (isPair && effBB >= 40 && pct <= 35) callPct = Math.max(callPct, pct); // set-mining with deep stacks
    if (pct <= callPct) {
      const why = isPair && pct > 15 ? `${top}. Call to try to hit three of a kind — stacks are deep enough to win a big pot if you do.` : `${top}. Good enough to call the raise${pos === 'BB' ? ' from the big blind (you already have chips in)' : ''}.`;
      return make(la, 'call', why, undefined, pct > callPct * 0.8);
    }
    return make(la, 'fold', `${top}. Facing a raise of ${Math.round(raiseBB * 10) / 10} big blinds, this hand isn't strong enough.`, undefined, pct <= callPct * 1.25);
  }

  if (ctx.raises === 2) {
    if (VALUE_4BET.has(cls)) {
      const r = effBB <= 60 ? { action: 'allin' as const, to: la.maxTo } : raiseOrAllIn(la, 2.3 * s.currentBet, bb, 0.35);
      return make(la, r.action, `${top}. Re-raise again (4-bet) — a premium hand.`, r.to);
    }
    if (CALL_3BET.has(cls) && la.toCall <= 0.3 * (me.stack + me.committed)) {
      return make(la, 'call', `${top}. Strong enough to call the re-raise, not to raise again.`, undefined, true);
    }
    return make(la, 'fold', `${top}. Facing a re-raise (3-bet), fold all but the strongest hands.`);
  }

  // Facing a 4-bet or more.
  if (cls === 'AA' || cls === 'KK') return make(la, la.canBetOrRaise ? 'allin' : 'call', `${top}. Get all your chips in.`, la.maxTo);
  if (CALL_4BET.has(cls)) return make(la, 'call', `${top}. Very strong, but against this much raising, call rather than raise.`, undefined, true);
  return make(la, 'fold', `${top}. After this many raises they almost always have a premium hand. Fold.`);
}

function advisePostflop(inp: AdviceInput, la: LegalActions): Advice | null {
  const s = inp.state;
  const E = inp.equity;
  if (E == null) return null;
  const bb = s.config.bb;
  const opponents = s.players.filter((p) => !p.folded && p.seat !== inp.heroSeat).length;
  const pot = potSize(s);
  const river = s.street === 'river';
  const eTxt = `You win about ${pctText(E)} against the hands they likely have`;
  const strongDraw = !!inp.draws?.draws.some((d) => d === 'Flush draw' || d.startsWith('Open-ended'));

  if (la.toCall > 0) {
    const need = requiredEquity(pot, la.toCall);
    const needTxt = `you need ${pctText(need)} to call`;
    const raiseTh = Math.max(0.68 - 0.1 * (opponents - 1), need + 0.25);
    if (E >= raiseTh && la.canBetOrRaise) {
      const r = raiseOrAllIn(la, 3 * s.currentBet, bb);
      return make(la, r.action, `${eTxt} — well ahead. Raise to build the pot.`, r.to, E < raiseTh + 0.05);
    }
    if (E >= need) {
      return make(la, 'call', `${eTxt}, and ${needTxt}. Calling makes money in the long run.`, undefined, E < need + 0.04);
    }
    const behind = effectiveStack(s, inp.heroSeat) - la.toCall;
    if (!river && strongDraw && E + 0.07 >= need && behind >= 6 * la.toCall) {
      return make(la, 'call', `${eTxt}; ${needTxt}. You're a bit short, but with a strong draw and deep stacks you can win a lot more when you hit.`, undefined, true);
    }
    return make(la, 'fold', `${eTxt}, but ${needTxt}. Fold.`, undefined, E >= need - 0.04);
  }

  // Nobody has bet: check or bet.
  const valueTh = opponents === 1 ? 0.62 : opponents === 2 ? 0.5 : 0.42;
  if (E >= valueTh) {
    const frac = E >= 0.8 ? 0.75 : river ? 0.5 : 0.66;
    const r = raiseOrAllIn(la, pot * frac, bb, 0.6);
    return make(la, r.action, `${eTxt}. Bet for value — worse hands will call.`, r.to, E < valueTh + 0.04);
  }
  const ctx = preflopContext(s, inp.heroSeat);
  const firstToBetOnFlop = s.street === 'flop' && !s.log.some((a) => a.street === 'flop' && (a.kind === 'bet' || a.kind === 'raise'));
  if (firstToBetOnFlop && ctx.lastRaiser === inp.heroSeat && opponents === 1 && E >= 0.38) {
    const r = raiseOrAllIn(la, pot / 3, bb, 0.6);
    return make(la, r.action, `${eTxt}. You raised before the flop, so a small bet (continuation bet) often wins the pot right away.`, r.to, true);
  }
  if (!river && strongDraw && opponents <= 2 && E >= 0.3) {
    const r = raiseOrAllIn(la, pot * 0.5, bb, 0.6);
    return make(la, r.action, `${eTxt}. Bet your draw: you can win now if they fold, or hit later.`, r.to, true);
  }
  return make(la, 'check', `${eTxt}. Not strong enough to bet — check.`, undefined, E >= valueTh - 0.05);
}

/** Advice for the player whose turn it is, if that's you and your cards are known. */
export function advise(inp: AdviceInput): Advice | null {
  const la = legalActions(inp.state);
  if (!la || la.seat !== inp.heroSeat || inp.heroCards.length !== 2) return null;
  if (inp.state.street === 'preflop') return advisePreflop(inp, la);
  return advisePostflop(inp, la);
}

/** The table action that carries out a piece of advice. */
export function adviceToAction(a: Advice, la: LegalActions): Action {
  const seat = la.seat;
  switch (a.action) {
    case 'fold':
      return { seat, kind: 'fold' };
    case 'check':
      return { seat, kind: 'check' };
    case 'call':
      return { seat, kind: 'call' };
    case 'bet':
    case 'raise':
      return { seat, kind: la.isBet ? 'bet' : 'raise', to: a.to };
    case 'allin':
      return la.canBetOrRaise ? { seat, kind: la.isBet ? 'bet' : 'raise', to: la.maxTo } : { seat, kind: 'call' };
  }
}
