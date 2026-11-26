import { useEffect, useMemo, useState } from 'react';
import { handText } from '../app/handText';
import { showToast, useApp } from '../app/store';
import type { HandRecord, Session } from '../app/types';
import { HERO_KEY, computeStats, pfrPct, vpipPct } from '../app/stats';
import { formatChips, formatNet } from '../poker/format';
import { deleteHand, listHands, listSessions } from '../storage/db';
import { CardRow, Sheet } from './components';

export function History() {
  const version = useApp((s) => s.historyVersion);
  const active = useApp((s) => s.session);
  const [hands, setHands] = useState<HandRecord[] | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [open, setOpen] = useState<HandRecord | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([listHands(), listSessions()])
      .then(([h, s]) => {
        if (!alive) return;
        setHands(h);
        setSessions(s);
      })
      .catch((e) => showToast('Could not load history: ' + String(e), 'error'));
    return () => {
      alive = false;
    };
  }, [version, reload]);

  const groups = useMemo(() => {
    const bySession = new Map<string, HandRecord[]>();
    for (const h of hands ?? []) {
      const list = bySession.get(h.sessionId) ?? [];
      list.push(h);
      bySession.set(h.sessionId, list);
    }
    const order = [...bySession.keys()].sort(
      (a, b) => (bySession.get(b)![0].endedAt ?? 0) - (bySession.get(a)![0].endedAt ?? 0),
    );
    return order.map((id) => ({
      session: sessions.find((s) => s.id === id) ?? (active?.id === id ? active : undefined),
      hands: bySession.get(id)!,
    }));
  }, [hands, sessions, active]);

  if (hands == null) return <div className="screen" />;
  if (hands.length === 0) {
    return (
      <div className="screen">
        <h1>History</h1>
        <div className="empty-state">No hands yet. Finished hands show up here.</div>
      </div>
    );
  }

  return (
    <div className="screen">
      <h1>History</h1>
      {groups.map(({ session, hands: list }) => {
        const net = list.reduce((sum, h) => sum + (h.heroNet ?? 0), 0);
        const me = computeStats(list).get(HERO_KEY);
        return (
          <div key={list[0].sessionId}>
            <h2 className="row">
              <span className="grow">{session?.name ?? 'Session'}</span>
              <span className={net > 0 ? 'pos-num' : net < 0 ? 'neg-num' : ''} style={{ textTransform: 'none' }}>
                {list.length} {list.length === 1 ? 'hand' : 'hands'} · {formatNet(net)}
              </span>
            </h2>
            {me && me.hands > 0 && (
              <p className="small muted" style={{ margin: '-4px 0 8px' }}>
                You played {vpipPct(me)}% of your hands and raised first {pfrPct(me)}%. (Winning players usually
                play about 20–30% and raise most of those.)
              </p>
            )}
            {list.map((h) => (
              <button key={h.id} className="list-item" onClick={() => setOpen(h)}>
                <span className="muted" style={{ width: 34 }}>
                  #{h.number}
                </span>
                {h.heroCards.length === 2 ? <CardRow cards={h.heroCards} slots={2} small /> : <span className="muted small" style={{ width: 60 }}>—</span>}
                <span className="grow" style={{ overflow: 'hidden' }}>
                  {h.board.length > 0 && <CardRow cards={h.board} slots={h.board.length} small />}
                </span>
                <b className={h.heroNet != null && h.heroNet > 0 ? 'pos-num' : h.heroNet != null && h.heroNet < 0 ? 'neg-num' : 'muted'}>
                  {h.heroNet == null ? '—' : formatNet(h.heroNet)}
                </b>
              </button>
            ))}
          </div>
        );
      })}
      {open && (
        <HandDetail
          hand={open}
          onClose={() => setOpen(null)}
          onDeleted={() => {
            setOpen(null);
            setReload((x) => x + 1);
          }}
        />
      )}
    </div>
  );
}

const STREET_TITLE = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' } as const;

function HandDetail({ hand, onClose, onDeleted }: { hand: HandRecord; onClose: () => void; onDeleted: () => void }) {
  const t = useMemo(() => handText(hand), [hand]);
  const c = hand.config;
  return (
    <Sheet title={`Hand #${hand.number}`} onClose={onClose}>
      <div className="small muted" style={{ marginBottom: 8 }}>
        {new Date(hand.endedAt).toLocaleString()} · {hand.gameType === 'cash' ? 'Cash' : 'Tournament'} · {formatChips(c.sb)}/{formatChips(c.bb)}
        {c.ante > 0 ? ` ante ${formatChips(c.ante)}` : ''}
      </div>
      {hand.heroCards.length === 2 && (
        <div className="row" style={{ marginBottom: 8 }}>
          <span className="muted">Your cards</span>
          <CardRow cards={hand.heroCards} slots={2} />
        </div>
      )}
      <div className="panel" style={{ padding: '6px 10px', marginBottom: 6 }}>
        {t.players.map((p) => (
          <div key={p.seat} className="row log-line">
            <span className="muted" style={{ width: 54, fontSize: 13, fontWeight: 700 }}>
              {p.position}
            </span>
            <span className="grow" style={{ fontWeight: 600, color: p.isHero ? 'var(--gold)' : undefined }}>
              {p.name}
            </span>
            <span>{formatChips(p.stack)}</span>
          </div>
        ))}
      </div>
      {t.blocks.map((b) => (
        <div key={b.street}>
          <div className="log-street">
            {STREET_TITLE[b.street]}
            {b.cards.length > 0 && <CardRow cards={b.cards} slots={b.cards.length} small />}
            {b.street !== 'preflop' && <span style={{ textTransform: 'none' }}>· pot {formatChips(b.potBefore)}</span>}
          </div>
          {b.lines.map((l, i) => (
            <div key={i} className="log-line">
              {l}
            </div>
          ))}
        </div>
      ))}
      {t.showdown.length > 0 && (
        <>
          <div className="log-street">Showdown</div>
          {t.showdown.map((l, i) => (
            <div key={i} className="log-line">
              {l}
            </div>
          ))}
        </>
      )}
      <div className="log-street">Result</div>
      {t.results.map((l, i) => (
        <div key={i} className="log-line">
          {l}
        </div>
      ))}
      <div style={{ height: 14 }} />
      <button
        className="btn ghost block"
        onClick={async () => {
          if (!confirm('Delete this hand from your history?')) return;
          await deleteHand(hand.id);
          showToast('Hand deleted');
          onDeleted();
        }}
      >
        Delete this hand
      </button>
    </Sheet>
  );
}
