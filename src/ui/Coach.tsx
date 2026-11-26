import type { Session } from '../app/types';
import { type PlayerStats, aggression, playerType, pfrPct, threeBetPct, vpipPct } from '../app/stats';
import { type CoachView, nameOf, statsFor } from '../coach/useCoach';
import type { Advice } from '../poker/advice';
import { type HandState, getPlayer } from '../poker/engine';
import { describePartial } from '../poker/evaluator';
import { formatChips } from '../poker/format';
import { CardRow, Sheet } from './components';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The strip above the action buttons: win chance, price to call, and the suggestion. */
export function CoachStrip({
  view,
  onOpen,
  onDo,
  onCards,
}: {
  view: CoachView;
  onOpen: () => void;
  onDo: (a: Advice) => void;
  onCards: () => void;
}) {
  if (view.blocked === 'no-cards') {
    return (
      <button className="coach coach-empty" onClick={onCards}>
        🃏 Tap here to enter your cards and get advice
      </button>
    );
  }
  const eq = view.result?.equity.equity ?? null;
  const good = eq != null && (view.need != null ? eq >= view.need : eq >= 0.5);
  const a = view.advice;
  return (
    <div className="coach">
      <button className="coach-stats" onClick={onOpen} aria-label="Coach details">
        <span className="stat">
          <span className="k">Win</span>
          <span className={`v ${eq == null ? '' : good ? 'good' : 'bad'}`}>{eq == null ? '…' : pct(eq)}</span>
        </span>
        {view.need != null && (
          <span className="stat">
            <span className="k">Need</span>
            <span className="v">{pct(view.need)}</span>
          </span>
        )}
        {view.heroPct != null && (
          <span className="stat">
            <span className="k">Hand</span>
            <span className="v small-v">Top {Math.max(1, Math.round(view.heroPct))}%</span>
          </span>
        )}
        <span className="grow" />
        <span className="more">Details ›</span>
      </button>
      {view.heroTurn && (a || view.thinking) && (
        <div className="coach-advice">
          {a ? (
            <>
              <div className="row">
                <span className="grow">
                  <span className="star">★</span> <b>{a.headline}</b>
                  {a.confidence === 'close' && <span className="close-tag">close call</span>}
                </span>
                <button className="btn primary do-it" onClick={() => onDo(a)}>
                  Do it
                </button>
              </div>
              <div className="reason">{a.reason}</div>
            </>
          ) : (
            <div className="reason">Working out the odds…</div>
          )}
        </div>
      )}
    </div>
  );
}

function StatsBlock({ st }: { st: PlayerStats }) {
  const type = playerType(st);
  return (
    <div className="small" style={{ marginTop: 3 }}>
      <div className="muted">
        Plays {vpipPct(st)}% of hands · raises first {pfrPct(st)}%
        {st.threeBetChances >= 5 ? ` · re-raises ${threeBetPct(st)}%` : ''}
        {st.calls + st.aggressive >= 5 ? ` · aggression ${aggression(st).toFixed(1)}` : ''} · {st.hands}{' '}
        {st.hands === 1 ? 'hand' : 'hands'}
      </div>
      {type ? (
        <div>
          <b>{type.label}:</b> {type.tip}
        </div>
      ) : (
        <div className="muted">Not enough hands yet to say what kind of player this is.</div>
      )}
    </div>
  );
}

/** Full breakdown: your hand, the odds, and what each opponent likely has. */
export function CoachSheet({
  view,
  session,
  state,
  stats,
  onClose,
}: {
  view: CoachView;
  session: Session;
  state: HandState;
  stats: Map<string, PlayerStats>;
  onClose: () => void;
}) {
  const h = session.current!;
  const r = view.result;
  const hero = session.heroSeat;
  const bb = state.config.bb;
  const made = describePartial([...h.heroCards, ...view.board]);
  return (
    <Sheet title="Coach" onClose={onClose}>
      {view.advice && (
        <div className="panel" style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 18 }}>
            <span className="star">★</span> <b>{view.advice.headline}</b>
            {view.advice.confidence === 'close' && <span className="close-tag">close call</span>}
          </div>
          <div style={{ marginTop: 4 }}>{view.advice.reason}</div>
        </div>
      )}

      <div className="row" style={{ marginBottom: 6 }}>
        <CardRow cards={h.heroCards} slots={2} />
        <div className="grow">
          <b>{made}</b>
          {view.heroPct != null && state.street === 'preflop' && (
            <div className="small muted">Top {Math.max(1, Math.round(view.heroPct))}% of starting hands</div>
          )}
        </div>
      </div>

      {view.draws && (view.draws.outs.length > 0 || view.draws.draws.length > 0) && (
        <div className="panel small" style={{ marginBottom: 8 }}>
          {view.draws.draws.length > 0 && <div><b>{view.draws.draws.join(', ')}</b></div>}
          <div>
            {view.draws.outs.length} {view.draws.outs.length === 1 ? 'card helps' : 'cards help'} you (“outs”): about{' '}
            {pct(view.draws.nextCard)} to hit on the next card
            {state.street === 'flop' ? `, ${pct(view.draws.byRiver)} by the river` : ''}.
          </div>
        </div>
      )}

      <h2>The numbers</h2>
      <div className="panel" style={{ padding: '4px 12px' }}>
        <NumRow k="Your win chance" v={r ? pct(r.equity.equity) : '…'} note={r?.basis} />
        <NumRow k="Against random hands" v={r ? pct(r.equityRandom) : '…'} note="if they could have anything" />
        <NumRow k="Pot" v={formatChips(view.pot)} />
        {view.toCall > 0 && view.need != null && (
            <NumRow k="You need to win" v={pct(view.need)} note={`pot odds ${view.potOdds}: below this, calling loses money`} />
        )}
        {view.toCall > 0 && <NumRow k="To call" v={formatChips(view.toCall)} />}
        <NumRow k="Effective stack" v={`${Math.round(view.effBB)} BB`} note="chips that can be won or lost, in big blinds" />
        {state.street !== 'preflop' && Number.isFinite(view.spr) && (
          <NumRow k="Stack-to-pot" v={view.spr.toFixed(1)} note="under 3: be ready to go all-in with a good hand" />
        )}
        {view.m != null && <NumRow k="Tournament M" v={view.m.toFixed(1)} note="rounds of blinds you can afford; under 10 means push-or-fold soon" />}
        {view.boardMissing && <div className="small neg-num" style={{ padding: '6px 0' }}>Enter the board cards for accurate numbers.</div>}
      </div>

      <h2>Opponents</h2>
      {r ? (
        r.opponents.map((o) => {
          const p = getPlayer(state, o.seat);
          const st = statsFor(stats, session, o.seat, p.name);
          return (
            <div key={o.seat} className="panel" style={{ marginBottom: 6 }}>
              <div>
                <b>{nameOf(state, o.seat, hero)}</b> <span className="muted small">{p.position}</span> ·{' '}
                {formatChips(p.stack)} ({Math.round(p.stack / bb)} BB)
              </div>
              <div className="small">
                {o.label}
                {o.postflop.length > 0 ? `; then ${o.postflop.join('; ')}` : ''}. Likely holding about the top{' '}
                {Math.max(1, Math.round(o.rangePct))}% of hands.
              </div>
              {st ? <StatsBlock st={st} /> : <div className="small muted">No history with this player yet.</div>}
            </div>
          );
        })
      ) : (
        <div className="muted">Working it out…</div>
      )}
      <p className="small muted">
        Suggestions use simple, solid poker rules and estimates. They're a guide, not a guarantee.
      </p>
    </Sheet>
  );
}

function NumRow({ k, v, note }: { k: string; v: string; note?: string }) {
  return (
    <div className="num-row">
      <div className="grow">
        {k}
        {note && <div className="small muted">{note}</div>}
      </div>
      <b>{v}</b>
    </div>
  );
}

