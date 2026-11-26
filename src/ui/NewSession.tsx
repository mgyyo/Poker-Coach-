import { useEffect, useState } from 'react';
import { newSession } from '../app/sessionOps';
import { startSession } from '../app/store';
import type { GameType } from '../app/types';
import type { AnteMode } from '../poker/engine';
import { formatBB } from '../poker/format';
import { getKV, setKV } from '../storage/db';
import { AnteChoice } from './TableView';
import { AmountField } from './components';

interface SetupPrefs {
  gameType: GameType;
  tableSize: number;
  sb: number;
  bb: number;
  ante: number;
  anteMode: AnteMode;
  stack: number;
}

const DEFAULTS: Record<GameType, SetupPrefs> = {
  cash: { gameType: 'cash', tableSize: 9, sb: 50, bb: 100, ante: 0, anteMode: 'none', stack: 10_000 },
  tournament: { gameType: 'tournament', tableSize: 9, sb: 25, bb: 50, ante: 0, anteMode: 'none', stack: 1_500 },
};

const KV_SETUP = 'lastSetup';

export function NewSession() {
  const [p, setP] = useState<SetupPrefs>(DEFAULTS.cash);
  const [button, setButton] = useState(1);
  const [showNames, setShowNames] = useState(false);
  const [names, setNames] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  // Start from what was used last time.
  useEffect(() => {
    getKV<Record<GameType, SetupPrefs>>(KV_SETUP)
      .then((saved) => {
        if (saved?.cash) setP(saved.cash);
      })
      .catch(() => {});
  }, []);

  const switchType = async (t: GameType) => {
    const saved = await getKV<Record<GameType, SetupPrefs>>(KV_SETUP).catch(() => undefined);
    setP(saved?.[t] ?? DEFAULTS[t]);
  };

  const set = <K extends keyof SetupPrefs>(k: K, v: SetupPrefs[K]) => setP((x) => ({ ...x, [k]: v }));
  const seatNums = Array.from({ length: p.tableSize }, (_, i) => i + 1);
  const valid = p.bb > 0 && p.sb >= 0 && p.stack > 0;

  const start = async () => {
    setBusy(true);
    try {
      const saved = (await getKV<Record<GameType, SetupPrefs>>(KV_SETUP).catch(() => undefined)) ?? {};
      await setKV(KV_SETUP, { ...saved, [p.gameType]: p });
    } catch {
      // not important
    }
    const s = newSession({
      gameType: p.gameType,
      tableSize: p.tableSize,
      heroSeat: 1,
      button: Math.min(button, p.tableSize),
      settings: { sb: p.sb, bb: p.bb, ante: p.anteMode === 'none' ? 0 : p.ante, anteMode: p.anteMode },
      defaultStack: p.stack,
      names,
    });
    await startSession(s);
    setBusy(false);
  };

  return (
    <div className="screen">
      <h1>New session</h1>
      <div className="seg" style={{ marginBottom: 14 }}>
        <button className={p.gameType === 'cash' ? 'on' : ''} onClick={() => void switchType('cash')}>
          Cash game
        </button>
        <button className={p.gameType === 'tournament' ? 'on' : ''} onClick={() => void switchType('tournament')}>
          Tournament
        </button>
      </div>

      <div className="field">
        <span>Seats at the table</span>
        <div className="chips">
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <button key={n} className={`chip${p.tableSize === n ? ' on' : ''}`} onClick={() => set('tableSize', n)}>
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="grid2">
        <AmountField label="Small blind" value={p.sb} onChange={(v) => set('sb', v)} />
        <AmountField label="Big blind" value={p.bb} onChange={(v) => set('bb', v)} />
      </div>
      <div className="field">
        <span>Ante</span>
      </div>
      <AnteChoice value={p.anteMode} onChange={(m) => set('anteMode', m)} />
      {p.anteMode !== 'none' && (
        <AmountField label={p.anteMode === 'bb' ? 'Ante (paid by the big blind)' : 'Ante per player'} value={p.ante} onChange={(v) => set('ante', v)} />
      )}
      <AmountField
        label={`Starting chips for everyone (${formatBB(p.stack, p.bb)})`}
        value={p.stack}
        onChange={(v) => set('stack', v)}
        bb={p.bb}
      />

      <div className="field">
        <span>Who has the dealer button?</span>
        <div className="chips">
          {seatNums.map((n) => (
            <button key={n} className={`chip${button === n ? ' on' : ''}`} onClick={() => setButton(n)}>
              {n === 1 ? 'You' : n}
            </button>
          ))}
        </div>
        <p className="small muted">
          You are Seat 1. The other seats are numbered clockwise from you, so Seat 2 is the player on your left.
        </p>
      </div>

      {!showNames ? (
        <button className="link" onClick={() => setShowNames(true)}>
          + Add player names (optional)
        </button>
      ) : (
        <div className="field">
          <span>Player names (optional — you can add them later)</span>
          {seatNums.slice(1).map((n) => (
            <input
              key={n}
              className="input"
              style={{ marginBottom: 6 }}
              placeholder={`Seat ${n}`}
              value={names[n] ?? ''}
              onChange={(e) => setNames({ ...names, [n]: e.target.value })}
              autoComplete="off"
            />
          ))}
        </div>
      )}

      <div style={{ height: 16 }} />
      <button className="btn primary big block" disabled={!valid || busy} onClick={() => void start()}>
        Start session
      </button>
      <p className="small muted center">Stacks, names, empty seats and blinds can all be changed later.</p>
    </div>
  );
}
