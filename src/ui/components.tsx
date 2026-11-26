import { type ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Card, RANKS_HIGH_FIRST, SUITS, SUIT_SYMBOL, rankLabel } from '../poker/cards';
import { keypadInput, parseAmount } from '../poker/format';

export function PlayingCard({ card, small }: { card?: Card | null; small?: boolean }) {
  if (!card) {
    return (
      <span className={`pcard empty${small ? ' sm' : ''}`}>
        <span className="r">?</span>
      </span>
    );
  }
  return (
    <span className={`pcard suit-${card[1]}${small ? ' sm' : ''}`} aria-label={card}>
      <span className="r">{rankLabel(card[0])}</span>
      <span className="s">{SUIT_SYMBOL[card[1]]}</span>
    </span>
  );
}

export function CardRow({ cards, slots, small }: { cards: Card[]; slots: number; small?: boolean }) {
  const items = [];
  for (let i = 0; i < slots; i++) items.push(<PlayingCard key={i} card={cards[i]} small={small} />);
  return <span className="cards">{items}</span>;
}

/** Slide-up panel at the bottom of the screen (easy to reach with a thumb). */
export function Sheet({
  title,
  onClose,
  children,
  right,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  right?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Rendered at the top of the page so panels opened from other panels stack cleanly.
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={typeof title === 'string' ? title : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>{title}</h3>
          {right}
          <button className="sheet-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Pick cards with one tap each. Closes by itself once `count` cards are picked.
 * Tap a picked card again (in the grid or the slots) to remove it.
 */
export function CardPicker({
  title,
  initial,
  count,
  used,
  onDone,
  onClose,
  extra,
}: {
  title: string;
  initial: Card[];
  count: number;
  used: Card[];
  onDone: (cards: Card[]) => void;
  onClose: () => void;
  extra?: ReactNode;
}) {
  const [sel, setSel] = useState<Card[]>(initial.slice(0, count));
  const usedSet = new Set(used);

  const toggle = (c: Card) => {
    if (sel.includes(c)) {
      setSel(sel.filter((x) => x !== c));
      return;
    }
    if (sel.length >= count) return;
    const next = [...sel, c];
    setSel(next);
    if (next.length === count) onDone(next);
  };

  const block = (ranks: string) => (
    <div className="picker-block">
      {[...ranks].flatMap((r) =>
        [...SUITS].map((s) => {
          const c = r + s;
          const isSel = sel.includes(c);
          return (
            <button
              key={c}
              className={`pick suit-${s}${isSel ? ' sel' : ''}`}
              disabled={usedSet.has(c) && !isSel}
              onClick={() => toggle(c)}
              aria-label={c}
            >
              {rankLabel(r)}
              <span>{SUIT_SYMBOL[s]}</span>
            </button>
          );
        }),
      )}
    </div>
  );

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="picker-slots">
        {Array.from({ length: count }, (_, i) => (
          <button key={i} onClick={() => sel[i] && setSel(sel.filter((x) => x !== sel[i]))}>
            <PlayingCard card={sel[i]} />
          </button>
        ))}
      </div>
      <div className="picker-grid">
        {block(RANKS_HIGH_FIRST.slice(0, 7))}
        {block(RANKS_HIGH_FIRST.slice(7))}
      </div>
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn ghost" onClick={() => setSel([])}>
          Clear
        </button>
        <button className="btn primary" onClick={() => onDone(sel)}>
          {sel.length === 0 ? 'Skip' : 'Done'}
        </button>
      </div>
      {extra}
    </Sheet>
  );
}

/** Custom number pad: no phone keyboard popping up and covering the screen. */
export function Keypad({
  onKey,
  showBB,
}: {
  onKey: (k: string) => void;
  showBB?: boolean;
}) {
  const keys = ['1', '2', '3', 'K', '4', '5', '6', 'M', '7', '8', '9', showBB ? 'BB' : '000', '.', '0', '00', '⌫'];
  return (
    <div className="keypad">
      {keys.map((k) => (
        <button
          key={k}
          className={/[0-9]/.test(k) ? '' : 'fn'}
          onClick={() => onKey(k)}
          aria-label={k === '⌫' ? 'Delete' : k}
        >
          {k}
        </button>
      ))}
    </div>
  );
}

/** Tap-to-edit number field that opens the keypad in a sheet. */
export function AmountField({
  label,
  value,
  onChange,
  bb,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  bb?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <span>{label}</span>
      <button type="button" className="input" style={{ textAlign: 'left' }} onClick={() => setOpen(true)}>
        {value.toLocaleString('en-US')}
      </button>
      {open && (
        <NumberSheet
          title={label}
          initial={value}
          bb={bb}
          onDone={(n) => {
            onChange(n);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

export function NumberSheet({
  title,
  initial,
  onDone,
  onClose,
  bb,
}: {
  title: string;
  initial: number;
  onDone: (n: number) => void;
  onClose: () => void;
  bb?: number;
}) {
  const [text, setText] = useState('');
  const value = parseAmount(text, bb);
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="amount-display">
        <div className="val">{text === '' ? initial.toLocaleString('en-US') : value != null ? value.toLocaleString('en-US') : text}</div>
        <div className="hint">{text === '' ? 'Type a new amount' : text}</div>
      </div>
      <Keypad onKey={(k) => setText((t) => keypadInput(t, k))} showBB={!!bb} />
      <button
        className="btn primary big block"
        disabled={text !== '' && value == null}
        onClick={() => onDone(text === '' ? initial : value!)}
      >
        Save
      </button>
    </Sheet>
  );
}
