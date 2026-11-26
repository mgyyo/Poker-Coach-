import { useState } from 'react';
import { setButton, startNextHand, updateSeats, updateSettings } from '../app/sessionOps';
import { update, useApp } from '../app/store';
import { playerType, pfrPct, vpipPct } from '../app/stats';
import { statsFor } from '../coach/useCoach';
import type { Session } from '../app/types';
import type { AnteMode } from '../poker/engine';
import { formatBB, formatChips, formatNet } from '../poker/format';
import { type SeatInfo, buttonFor, dealtInSeats } from '../poker/table';
import { AmountField, Sheet } from './components';

export function TableView({ session }: { session: Session }) {
  const [editSeat, setEditSeat] = useState<number | null>(null);
  const [editBlinds, setEditBlinds] = useState(false);
  const st = session.settings;
  const players = dealtInSeats(session.seats);
  const button = buttonFor(session.seats, session.button, false);
  const last = session.lastResult;
  const heroSeatInfo = session.seats.find((s) => s.seat === session.heroSeat)!;
  const stats = useApp((s) => s.stats);

  return (
    <div className="screen">
      <div className="row" style={{ marginBottom: 4 }}>
        <h1 className="grow" style={{ margin: 0 }}>
          {session.name}
        </h1>
      </div>
      <button className="list-item" onClick={() => setEditBlinds(true)}>
        <span className="grow">
          <b>
            Blinds {formatChips(st.sb)}/{formatChips(st.bb)}
          </b>
          {st.ante > 0 && (
            <span className="muted">
              {' '}
              · ante {formatChips(st.ante)}
              {st.anteMode === 'bb' ? ' (big blind ante)' : ''}
            </span>
          )}
          <div className="small muted">{session.gameType === 'cash' ? 'Cash game' : 'Tournament'} · tap to change</div>
        </span>
        <span className="muted">✎</span>
      </button>

      {last && (
        <div className="panel" style={{ marginBottom: 6 }}>
          <div className="small muted">Last hand (#{last.number})</div>
          <div>
            <b>{last.text}</b>
            {last.heroNet != null && last.heroNet !== 0 && (
              <span className={last.heroNet > 0 ? 'pos-num' : 'neg-num'}> · you {formatNet(last.heroNet)}</span>
            )}
          </div>
        </div>
      )}

      <h2>Table</h2>
      <div className="panel" style={{ padding: 0 }}>
        {session.seats.map((s) => (
          <button key={s.seat} className="table-seat" onClick={() => setEditSeat(s.seat)}>
            <span className="num">{s.seat}</span>
            <span style={{ width: 26 }}>{s.seat === button && !s.empty ? <span className="dealer">D</span> : null}</span>
            <span className="grow" style={{ fontWeight: 700, opacity: s.empty ? 0.4 : 1 }}>
              {s.seat === session.heroSeat ? <span style={{ color: 'var(--gold)' }}>You</span> : s.empty ? 'Empty seat' : s.name}
              {!s.empty && s.sittingOut && <span className="muted small"> · sitting out</span>}
              {!s.empty && !s.sittingOut && s.stack <= 0 && (
                <span className="neg-num small"> · {session.gameType === 'tournament' ? 'out' : 'no chips'}</span>
              )}
              {!s.empty &&
                (() => {
                  const st = statsFor(stats, session, s.seat, s.name);
                  if (!st || st.hands === 0) return null;
                  const type = playerType(st);
                  return (
                    <span className="seat-sub" style={{ fontSize: 12 }}>
                      {type ? `${type.label} · ` : ''}plays {vpipPct(st)}% · raises {pfrPct(st)}% · {st.hands}{' '}
                      {st.hands === 1 ? 'hand' : 'hands'}
                    </span>
                  );
                })()}
            </span>
            {!s.empty && (
              <span className="right" style={{ textAlign: 'right' }}>
                <b>{formatChips(s.stack)}</b>
                <div className="small muted">{formatBB(s.stack, st.bb)}</div>
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="small muted">
        Seats go clockwise from you: Seat 2 is on your left. Tap a seat to change its name, chips, or
        give it the dealer button.
      </p>

      <div style={{ height: 8 }} />
      {heroSeatInfo.stack <= 0 && <p className="small neg-num">You have no chips — tap your seat to add some, or hands are dealt without you.</p>}
      <button
        className="btn primary big block"
        disabled={players.length < 2}
        onClick={() => update((s) => startNextHand(s))}
      >
        {players.length < 2 ? 'Need 2 players with chips' : `Deal hand #${session.handCount + 1}`}
      </button>

      {editSeat != null && (
        <SeatSheet
          session={session}
          seat={session.seats.find((s) => s.seat === editSeat)!}
          isButton={editSeat === button}
          onClose={() => setEditSeat(null)}
        />
      )}
      {editBlinds && <BlindsSheet session={session} onClose={() => setEditBlinds(false)} />}
    </div>
  );
}

function SeatSheet({
  session,
  seat,
  isButton,
  onClose,
}: {
  session: Session;
  seat: SeatInfo;
  isButton: boolean;
  onClose: () => void;
}) {
  const isHero = seat.seat === session.heroSeat;
  const [name, setName] = useState(seat.name);
  const [stack, setStack] = useState(seat.stack);
  const [empty, setEmpty] = useState(seat.empty);
  const [sittingOut, setSittingOut] = useState(seat.sittingOut);
  const [dealer, setDealer] = useState(isButton);

  const save = () => {
    const seats = session.seats.map((s) =>
      s.seat === seat.seat
        ? { ...s, name: isHero ? s.name : name.trim() || `Seat ${s.seat}`, stack, empty: isHero ? false : empty, sittingOut }
        : s,
    );
    update((s) => {
      let next = updateSeats(s, seats);
      if (dealer && !isButton) next = setButton(next, seat.seat);
      return next;
    });
    onClose();
  };

  return (
    <Sheet title={isHero ? 'Your seat' : `Seat ${seat.seat}`} onClose={onClose}>
      {!isHero && (
        <label className="field">
          <span>Name (as shown in the poker app)</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={`Seat ${seat.seat}`} autoComplete="off" />
        </label>
      )}
      <AmountField label="Chips" value={stack} onChange={setStack} bb={session.settings.bb} />
      {session.gameType === 'cash' && stack < session.startingStack && (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setStack(session.startingStack)}>
          Rebuy to {formatChips(session.startingStack)}
        </button>
      )}
      {!isHero && (
        <label className="toggle">
          Empty seat (nobody here)
          <input type="checkbox" checked={empty} onChange={(e) => setEmpty(e.target.checked)} />
        </label>
      )}
      <label className="toggle">
        Sitting out (not dealt in)
        <input type="checkbox" checked={sittingOut} onChange={(e) => setSittingOut(e.target.checked)} />
      </label>
      <label className="toggle">
        Has the dealer button
        <input type="checkbox" checked={dealer} disabled={isButton} onChange={(e) => setDealer(e.target.checked)} />
      </label>
      <div style={{ height: 12 }} />
      <button className="btn primary big block" onClick={save}>
        Save
      </button>
    </Sheet>
  );
}

export function AnteChoice({ value, onChange }: { value: AnteMode; onChange: (m: AnteMode) => void }) {
  return (
    <div className="seg" style={{ marginBottom: 12 }}>
      {(
        [
          ['none', 'No ante'],
          ['each', 'Everyone'],
          ['bb', 'BB ante'],
        ] as const
      ).map(([m, label]) => (
        <button key={m} className={value === m ? 'on' : ''} onClick={() => onChange(m)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function BlindsSheet({ session, onClose }: { session: Session; onClose: () => void }) {
  const [sb, setSb] = useState(session.settings.sb);
  const [bb, setBb] = useState(session.settings.bb);
  const [ante, setAnte] = useState(session.settings.ante);
  const [anteMode, setAnteMode] = useState<AnteMode>(session.settings.anteMode);
  const valid = bb > 0 && sb >= 0;
  return (
    <Sheet title="Blinds" onClose={onClose}>
      <div className="grid2">
        <AmountField label="Small blind" value={sb} onChange={setSb} />
        <AmountField label="Big blind" value={bb} onChange={setBb} />
      </div>
      <div className="field">
        <span className="muted small" style={{ fontWeight: 600 }}>
          Ante
        </span>
      </div>
      <AnteChoice value={anteMode} onChange={setAnteMode} />
      {anteMode !== 'none' && (
        <AmountField label={anteMode === 'bb' ? 'Ante (paid by the big blind)' : 'Ante per player'} value={ante} onChange={setAnte} />
      )}
      <button
        className="btn primary big block"
        disabled={!valid}
        onClick={() => {
          update((s) => updateSettings(s, { sb, bb, ante: anteMode === 'none' ? 0 : ante, anteMode }));
          onClose();
        }}
      >
        Save
      </button>
    </Sheet>
  );
}
