import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addActions,
  currentState,
  discardHand,
  knownHoleCards,
  potViews,
  setBoard,
  setHeroCards,
  setManualWinners,
  setShown,
  undoAction,
  usedCards,
} from '../app/sessionOps';
import { completeHand, update, useApp } from '../app/store';
import { type PlayerStats, playerType, vpipPct } from '../app/stats';
import { statsFor, useCoach } from '../coach/useCoach';
import { type AdviceAction, adviceToAction } from '../poker/advice';
import type { Session } from '../app/types';
import type { Card } from '../poker/cards';
import {
  type Action,
  BOARD_SIZE,
  type HandState,
  type LegalActions,
  type PlayerState,
  fastForwardTo,
  getPlayer,
  lastActionOnStreet,
  legalActions,
  livePlayers,
  potSize,
} from '../poker/engine';
import { describePartial } from '../poker/evaluator';
import { formatBB, formatChips, formatExact, keypadInput, parseAmount } from '../poker/format';
import { handNames } from '../poker/showdown';
import { betPresets } from '../poker/sizing';
import { CoachSheet, CoachStrip } from './Coach';
import { CardPicker, CardRow, Keypad, Sheet } from './components';

type SheetState =
  | null
  | { kind: 'hero' }
  | { kind: 'board'; count: number }
  | { kind: 'amount' }
  | { kind: 'seat'; seat: number }
  | { kind: 'shown'; seat: number }
  | { kind: 'menu' }
  | { kind: 'coach' };

const STREET_NAME = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' } as const;

export function HandView({ session }: { session: Session }) {
  const h = session.current!;
  const state = useMemo(() => currentState(h), [h]);
  const legal = legalActions(state);
  const hero = session.heroSeat;
  const heroP = state.players.find((p) => p.seat === hero) ?? null;
  const [sheet, setSheet] = useState<SheetState>(null);
  const bb = h.config.bb;
  const stats = useApp((s) => s.stats);
  const coach = useCoach(session, state, stats);

  // Open the card pickers by themselves at the right moments (once each).
  const autoOpened = useRef(new Set<string>());
  const boardNeeded = state.phase === 'showdown' ? 5 : BOARD_SIZE[state.street];
  useEffect(() => {
    const once = (key: string, s: SheetState) => {
      const k = `${h.id}:${key}`;
      if (autoOpened.current.has(k)) return false;
      autoOpened.current.add(k);
      setSheet(s);
      return true;
    };
    if (state.phase === 'done') return;
    if (heroP && h.heroCards.length < 2 && h.actions.length === 0) {
      if (once('hero', { kind: 'hero' })) return;
    }
    const heroStillIn = heroP && !heroP.folded;
    if (boardNeeded > h.board.length && (heroStillIn || state.phase === 'showdown')) {
      once(`board${boardNeeded}`, { kind: 'board', count: boardNeeded });
    }
  }, [h.id, h.heroCards.length, h.actions.length, h.board.length, boardNeeded, state.phase, heroP]);

  const act = (actions: Action[]) => update((s) => addActions(s, actions));

  // Board cards for streets reached so far (cards entered before an undo stay saved for later).
  const visibleBoard = h.board.slice(0, boardNeeded);
  const heroLine = heroP ? describePartial([...h.heroCards, ...visibleBoard]) : null;

  const onSeatTap = (p: PlayerState) => {
    if (state.phase === 'showdown' && !p.folded && p.seat !== hero) {
      setSheet({ kind: 'shown', seat: p.seat });
      return;
    }
    if (state.phase === 'betting' && p.seat !== state.toAct) {
      const ff = fastForwardTo(state, p.seat);
      if (ff && ff.length > 0) setSheet({ kind: 'seat', seat: p.seat });
    }
  };

  return (
    <div className="screen flush">
      <div className="hand-head">
        <b>#{h.number}</b>
        <span className="muted">
          {formatChips(h.config.sb)}/{formatChips(bb)}
          {h.config.ante > 0 ? ` (${formatChips(h.config.ante)})` : ''}
        </span>
        <span className="grow" />
        <span className="muted small">
          {state.phase === 'showdown' ? 'Showdown' : state.phase === 'done' ? 'Hand over' : STREET_NAME[state.street]}
        </span>
        <span className="pot">Pot {formatChips(potSize(state))}</span>
        <button className="icon-btn" onClick={() => setSheet({ kind: 'menu' })} aria-label="Hand menu">
          ⋯
        </button>
      </div>

      <div className="felt">
        {heroP && (
          <button onClick={() => setSheet({ kind: 'hero' })} aria-label="Your cards">
            <div className="label">You</div>
            <CardRow cards={h.heroCards} slots={2} />
          </button>
        )}
        <button className="grow" style={{ textAlign: 'left' }} onClick={() => setSheet({ kind: 'board', count: Math.max(3, boardNeeded) })} aria-label="Board">
          <div className="label">Board</div>
          <CardRow cards={visibleBoard} slots={5} />
          {heroLine && h.heroCards.length === 2 && <div className="made">{heroLine}</div>}
        </button>
      </div>

      {state.phase === 'showdown' ? (
        <ShowdownPanel session={session} state={state} onShown={(seat) => setSheet({ kind: 'shown', seat })} onBoard={() => setSheet({ kind: 'board', count: 5 })} />
      ) : (
        <div className="seats">
          {state.players.map((p) => (
            <SeatRow
              key={p.seat}
              p={p}
              state={state}
              isHero={p.seat === hero}
              heroCards={h.heroCards}
              stat={p.seat === hero ? undefined : statsFor(stats, session, p.seat, p.name)}
              onTap={() => onSeatTap(p)}
            />
          ))}
        </div>
      )}

      {state.phase === 'betting' && coach && (
        <CoachStrip
          view={coach}
          onOpen={() => setSheet({ kind: 'coach' })}
          onCards={() => setSheet({ kind: 'hero' })}
          onDo={(a) => legal && act([adviceToAction(a, legal)])}
        />
      )}
      {state.phase === 'betting' && legal && (
        <ActionBar
          state={state}
          legal={legal}
          suggested={coach?.advice?.action ?? null}
          heroSeat={heroP && !heroP.folded && !heroP.allIn ? hero : null}
          canUndo={h.actions.length > 0}
          onAct={act}
          onRaise={() => setSheet({ kind: 'amount' })}
        />
      )}
      {state.phase === 'done' && <DonePanel state={state} heroSeat={hero} />}
      {state.phase === 'showdown' && <ShowdownBar session={session} />}

      {sheet?.kind === 'hero' && (
        <CardPicker
          title="Your cards"
          initial={h.heroCards}
          count={2}
          used={usedCards(h, 'hero')}
          onClose={() => setSheet(null)}
          onDone={(cards) => {
            update((s) => setHeroCards(s, cards));
            setSheet(null);
          }}
        />
      )}
      {sheet?.kind === 'board' && (
        <CardPicker
          title={sheet.count === 3 ? 'Flop' : sheet.count === 4 ? 'Turn' : 'Board'}
          initial={h.board.slice(0, sheet.count)}
          count={sheet.count}
          used={usedCards(h, 'board')}
          onClose={() => setSheet(null)}
          onDone={(cards) => {
            // Keep any later cards already entered (e.g. before an undo) if they still fit.
            const tail = h.board.slice(sheet.count).filter((c) => !cards.includes(c));
            update((s) => setBoard(s, cards.length === sheet.count ? [...cards, ...tail] : cards));
            setSheet(null);
          }}
        />
      )}
      {sheet?.kind === 'shown' && (
        <CardPicker
          title={`${getPlayer(state, sheet.seat).name}'s cards`}
          initial={h.shown[sheet.seat] ?? []}
          count={2}
          used={usedCards(h, sheet.seat)}
          onClose={() => setSheet(null)}
          onDone={(cards) => {
            update((s) => setShown(s, sheet.seat, cards));
            setSheet(null);
          }}
        />
      )}
      {sheet?.kind === 'amount' && legal && (
        <AmountSheet
          state={state}
          legal={legal}
          name={legal.seat === hero ? 'You' : getPlayer(state, legal.seat).name}
          onClose={() => setSheet(null)}
          onConfirm={(to) => {
            if (act([{ seat: legal.seat, kind: legal.isBet ? 'bet' : 'raise', to }])) setSheet(null);
          }}
        />
      )}
      {sheet?.kind === 'seat' && (
        <Sheet title={getPlayer(state, sheet.seat).name} onClose={() => setSheet(null)}>
          <p className="muted">
            Move the action to this player. Everyone before them{' '}
            {state.currentBet > 0 ? 'folds' : 'checks'} (players facing a bet fold, others check).
          </p>
          <button
            className="btn primary big block"
            onClick={() => {
              const ff = fastForwardTo(state, sheet.seat);
              if (ff) act(ff);
              setSheet(null);
            }}
          >
            Action is on {getPlayer(state, sheet.seat).name}
          </button>
        </Sheet>
      )}
      {sheet?.kind === 'coach' && coach && (
        <CoachSheet view={coach} session={session} state={state} stats={stats} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'menu' && (
        <Sheet title={`Hand #${h.number}`} onClose={() => setSheet(null)}>
          <div className="stack-gap">
            {heroP && (
              <button className="btn block" onClick={() => setSheet({ kind: 'hero' })}>
                Change your cards
              </button>
            )}
            <button className="btn block" onClick={() => setSheet({ kind: 'board', count: Math.max(3, boardNeeded) })}>
              Change the board
            </button>
            <button
              className="btn block"
              disabled={h.actions.length === 0}
              onClick={() => {
                update(undoAction);
                setSheet(null);
              }}
            >
              ↶ Undo last action
            </button>
            <button
              className="btn danger block"
              onClick={() => {
                if (confirm('Throw away this hand? Stacks go back to how they were before it.')) {
                  update(discardHand);
                }
              }}
            >
              Discard this hand
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function actionTag(state: HandState, p: PlayerState): { text: string; cls: string } | null {
  if (p.folded) return { text: 'Folded', cls: 'fold' };
  const a = lastActionOnStreet(state, p.seat);
  if (a) {
    if (a.allIn) return { text: `All-in ${formatChips(a.to)}`, cls: 'allin' };
    if (a.kind === 'check') return { text: 'Check', cls: 'check' };
    if (a.kind === 'call') return { text: `Call ${formatChips(a.to)}`, cls: 'call' };
    if (a.kind === 'bet') return { text: `Bet ${formatChips(a.to)}`, cls: 'bet' };
    if (a.kind === 'raise') return { text: `Raise ${formatChips(a.to)}`, cls: 'raise' };
  }
  if (p.allIn) return { text: p.committed > 0 ? `All-in ${formatChips(p.committed)}` : 'All-in', cls: 'allin' };
  if (p.committed > 0) {
    const label = p.seat === state.bbSeat ? 'BB' : p.seat === state.sbSeat ? 'SB' : '';
    return { text: `${label} ${formatChips(p.committed)}`.trim(), cls: 'check' };
  }
  return null;
}

function SeatRow({
  p,
  state,
  isHero,
  heroCards,
  stat,
  onTap,
}: {
  p: PlayerState;
  state: HandState;
  isHero: boolean;
  heroCards: Card[];
  stat?: PlayerStats;
  onTap: () => void;
}) {
  const turn = state.toAct === p.seat;
  const tag = actionTag(state, p);
  const type = stat ? playerType(stat) : null;
  return (
    <button className={`seat${turn ? ' turn' : ''}${p.folded ? ' folded' : ''}`} onClick={onTap}>
      <span className="pos">{p.position === 'BTN' ? <span className="pos-btn">BTN</span> : p.position}</span>
      <span className="name">
        {isHero ? <span className="you">You</span> : p.name}
        {isHero && heroCards.length === 2 && (
          <span style={{ marginLeft: 6, verticalAlign: 'middle' }}>
            <CardRow cards={heroCards} slots={2} small />
          </span>
        )}
        {stat && stat.hands > 0 && (
          <span className="seat-sub">
            {type ? `${type.label} · ` : ''}plays {vpipPct(stat)}% · {stat.hands}h
          </span>
        )}
      </span>
      <span className="stack">{formatChips(p.stack)}</span>
      <span className="bet">{tag && <span className={`tag ${tag.cls}`}>{tag.text}</span>}</span>
    </button>
  );
}

function ActionBar({
  state,
  legal,
  heroSeat,
  canUndo,
  onAct,
  onRaise,
  suggested,
}: {
  state: HandState;
  legal: LegalActions;
  heroSeat: number | null;
  canUndo: boolean;
  suggested: AdviceAction | null;
  onAct: (a: Action[]) => boolean;
  onRaise: () => void;
}) {
  const p = getPlayer(state, legal.seat);
  const isHero = legal.seat === heroSeat;
  const seat = legal.seat;
  const skip = heroSeat != null && !isHero ? fastForwardTo(state, heroSeat) : null;
  const skipVerb = state.currentBet > 0 ? 'fold' : 'check';
  const hint = (a: AdviceAction | AdviceAction[]) =>
    suggested && (Array.isArray(a) ? a.includes(suggested) : a === suggested) ? ' suggested' : '';
  const allIn = () =>
    onAct([
      legal.canBetOrRaise
        ? { seat, kind: legal.isBet ? 'bet' : 'raise', to: legal.maxTo }
        : { seat, kind: 'call' },
    ]);

  return (
    <div className="actionbar">
      <div className="who">
        {isHero ? <b className="your">Your turn</b> : <b>{p.name}</b>}
        <span className="muted">{p.position}</span>
        <span className="grow" />
        <span className="muted">
          {legal.canCheck ? 'no bet to call' : `${formatChips(legal.toCall)} to call`}
          {bbHint(legal.toCall, state.config.bb)}
        </span>
      </div>
      <div className="btn-row">
        {legal.canCall && (
          <button className={`btn big fold${hint('fold')}`} onClick={() => onAct([{ seat, kind: 'fold' }])}>
            Fold
          </button>
        )}
        {legal.canCheck ? (
          <button className={`btn big call${hint('check')}`} onClick={() => onAct([{ seat, kind: 'check' }])}>
            Check
          </button>
        ) : (
          <button className={`btn big call col${hint('call')}`} onClick={() => onAct([{ seat, kind: 'call' }])}>
            {legal.callIsAllIn ? 'Call all-in' : 'Call'}
            <span className="sub">{formatChips(legal.toCall)}</span>
          </button>
        )}
        {legal.canBetOrRaise && (
          <button className={`btn big raise${hint(['bet', 'raise'])}`} onClick={onRaise}>
            {legal.isBet ? 'Bet…' : 'Raise…'}
          </button>
        )}
      </div>
      <div className="btn-row">
        <button className="btn ghost" disabled={!canUndo} onClick={undo}>
          ↶ Undo
        </button>
        {skip && skip.length > 0 && (
          <button className="btn ghost col" onClick={() => onAct(skip)}>
            ⏭ To you
            <span className="sub">
              {skip.length === 1 ? `1 player ${skipVerb}s` : `${skip.length} players ${skipVerb}`}
            </span>
          </button>
        )}
        {legal.canBetOrRaise && (
          <button className={`btn allin col${hint('allin')}`} onClick={allIn}>
            All-in
            <span className="sub">{formatChips(legal.maxTo)}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function undo() {
  update(undoAction);
}

function bbHint(n: number, bb: number): string {
  return n > 0 && bb > 0 ? ` · ${formatBB(n, bb)}` : '';
}

function AmountSheet({
  state,
  legal,
  name,
  onConfirm,
  onClose,
}: {
  state: HandState;
  legal: LegalActions;
  name: string;
  onConfirm: (to: number) => void;
  onClose: () => void;
}) {
  const bb = state.config.bb;
  const [text, setText] = useState('');
  const presets = betPresets(state, legal);
  const typed = parseAmount(text, bb);
  const value = typed == null ? null : Math.min(typed, legal.maxTo);
  const verb = legal.isBet ? 'Bet' : 'Raise to';
  let hint = legal.isBet
    ? `Min bet ${formatExact(legal.minTo)}`
    : `Raise to at least ${formatExact(legal.minTo)} · current bet ${formatExact(legal.currentBet)}`;
  let bad = false;
  if (text !== '' && typed == null) {
    hint = 'Not a number';
    bad = true;
  } else if (value != null) {
    if (typed! > legal.maxTo) hint = 'More than their chips — counts as all-in';
    else if (value <= legal.currentBet) {
      hint = `Must be more than ${formatExact(legal.currentBet)}`;
      bad = true;
    } else if (value < legal.minTo && value < legal.maxTo) {
      hint = `Below the minimum of ${formatExact(legal.minTo)} — double-check`;
      bad = true;
    } else hint = formatBB(value, bb);
  }
  const canConfirm = value != null && value > legal.currentBet;

  return (
    <Sheet title={`${name}: ${legal.isBet ? 'bet' : 'raise'}`} onClose={onClose}>
      <div className="presets">
        {presets.map((p) => (
          <button
            key={p.label}
            className={`btn ${p.label === 'All-in' ? 'allin' : ''}`}
            onClick={() => onConfirm(p.to)}
          >
            {p.label}
            <span className="sub">{p.sub}</span>
          </button>
        ))}
      </div>
      <div className="amount-display">
        <div className="val">{text === '' ? <span className="muted">or type it</span> : value != null ? formatExact(value) : text}</div>
        <div className={`hint${bad ? ' bad' : ''}`}>{hint}</div>
      </div>
      <Keypad onKey={(k) => setText((t) => keypadInput(t, k))} showBB />
      <button className="btn primary big block" disabled={!canConfirm} onClick={() => value != null && onConfirm(value)}>
        {value != null && canConfirm
          ? value === legal.maxTo
            ? `All-in ${formatExact(value)}`
            : `${verb} ${formatExact(value)}`
          : verb}
      </button>
    </Sheet>
  );
}

function DonePanel({ state, heroSeat }: { state: HandState; heroSeat: number }) {
  const winner = livePlayers(state)[0];
  const isHero = winner.seat === heroSeat;
  return (
    <div className="actionbar">
      <div className="result-line">
        🏆 {isHero ? 'You win' : `${winner.name} wins`} {formatChips(potSize(state))}
        <span className="muted small"> — everyone else folded</span>
      </div>
      <div className="btn-row">
        <button className="btn ghost" style={{ flex: '0 0 32%' }} onClick={undo}>
          ↶ Undo
        </button>
        <button className="btn primary big" onClick={() => void completeHand(true)}>
          Next hand ▶
        </button>
      </div>
      <button className="link" style={{ marginTop: 6 }} onClick={() => void completeHand(false)}>
        Finish and edit the table first
      </button>
    </div>
  );
}

function ShowdownPanel({
  session,
  state,
  onShown,
  onBoard,
}: {
  session: Session;
  state: HandState;
  onShown: (seat: number) => void;
  onBoard: () => void;
}) {
  const h = session.current!;
  const known = knownHoleCards(session);
  const names = handNames(h.board, known);
  const views = potViews(session);
  const live = livePlayers(state);
  const nameOf = (seat: number) => (seat === session.heroSeat ? 'You' : getPlayer(state, seat).name);
  let sideIdx = 0;

  return (
    <div className="seats" style={{ padding: '10px 12px' }}>
      <div className="row" style={{ marginBottom: 8 }}>
        <b className="grow">Showdown</b>
        {h.board.length < 5 && (
          <button className="btn" onClick={onBoard}>
            Add board ({5 - h.board.length} more)
          </button>
        )}
      </div>
      {live.map((p) => {
        const cards = known[p.seat];
        const isHero = p.seat === session.heroSeat;
        return (
          <div key={p.seat} className="sd-player">
            <span className="grow">
              <b>{nameOf(p.seat)}</b> <span className="muted small">{p.position}</span>
              <div className="small muted">{names[p.seat] ?? (cards ? '' : isHero ? 'Your cards not entered' : 'Cards not shown')}</div>
            </span>
            <button onClick={() => (isHero ? undefined : onShown(p.seat))} disabled={isHero} aria-label={`${nameOf(p.seat)} cards`}>
              {cards ? <CardRow cards={cards} slots={2} small /> : <span className="btn" style={{ minHeight: 40 }}>Show cards</span>}
            </button>
          </div>
        );
      })}

      <div style={{ height: 10 }} />
      {views.map((v, i) => {
        if (v.eligible.length === 1) {
          return (
            <div key={i} className="pot-box">
              <div className="small muted">
                {formatChips(v.amount)} not called — goes back to {nameOf(v.eligible[0])}
              </div>
            </div>
          );
        }
        const title = i === 0 ? 'Main pot' : `Side pot ${++sideIdx}`;
        return (
          <div key={i} className="pot-box">
            <div className="title">
              {title} · {formatChips(v.amount)}
            </div>
            {v.auto ? (
              <div>
                🏆 {v.auto.map(nameOf).join(' and ')} {v.auto.length > 1 ? 'split it' : v.auto[0] === session.heroSeat ? 'win' : 'wins'}
                {names[v.auto[0]] ? <span className="muted"> — {names[v.auto[0]]}</span> : null}
              </div>
            ) : (
              <>
                <div className="small muted" style={{ marginBottom: 6 }}>
                  Who won? Tap one (or more for a split).
                </div>
                <div className="chips">
                  {v.eligible.map((seat) => {
                    const on = v.winners?.includes(seat) ?? false;
                    return (
                      <button
                        key={seat}
                        className={`chip${on ? ' on' : ''}`}
                        onClick={() => {
                          const cur = v.winners ?? [];
                          const next = on ? cur.filter((x) => x !== seat) : [...cur, seat];
                          update((s) => setManualWinners(s, i, next));
                        }}
                      >
                        {nameOf(seat)}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ShowdownBar({ session }: { session: Session }) {
  const views = potViews(session);
  const ready = views.every((v) => v.winners && v.winners.length > 0);
  return (
    <div className="actionbar">
      <div className="btn-row">
        <button className="btn ghost" style={{ flex: '0 0 32%' }} onClick={undo}>
          ↶ Undo
        </button>
        <button className="btn primary big" disabled={!ready} onClick={() => void completeHand(true)}>
          {ready ? 'Next hand ▶' : 'Pick the winner'}
        </button>
      </div>
      {ready && (
        <button className="link" style={{ marginTop: 6 }} onClick={() => void completeHand(false)}>
          Finish and edit the table first
        </button>
      )}
    </div>
  );
}

