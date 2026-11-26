import { describe, expect, it } from 'vitest';
import { parseCards } from '../poker/cards';
import type { Action } from '../poker/engine';
import { handText } from './handText';
import { addActions, finishHand, newSession, setBoard, setHeroCards, setShown, startNextHand } from './sessionOps';

const A = (seat: number, kind: Action['kind'], to?: number): Action => ({ seat, kind, to });

function base() {
  return newSession({
    gameType: 'cash',
    tableSize: 3,
    heroSeat: 1,
    button: 1,
    settings: { sb: 50, bb: 100, ante: 0, anteMode: 'none' },
    defaultStack: 1000,
    names: { 2: 'Mike', 3: 'Ann' },
  });
}

describe('hand history text', () => {
  it('writes out a hand that went to showdown', () => {
    let s = startNextHand(base());
    s = setHeroCards(s, parseCards('As Ah'));
    s = addActions(s, [A(1, 'raise', 300), A(2, 'call'), A(3, 'fold'), A(2, 'check'), A(1, 'bet', 700), A(2, 'call')]);
    s = setBoard(s, parseCards('2c 7d 9h Js 3c'));
    s = setShown(s, 2, parseCards('Kc Kd'));
    const { record } = finishHand(s);
    const t = handText(record);
    expect(t.players.map((p) => `${p.position} ${p.name}`)).toEqual(['BTN You', 'SB Mike', 'BB Ann']);
    expect(t.blocks.map((b) => b.street)).toEqual(['preflop', 'flop', 'turn', 'river']);
    expect(t.blocks[0].lines).toEqual([
      'Mike posts small blind 50',
      'Ann posts big blind 100',
      'You raise to 300',
      'Mike calls 250',
      'Ann folds',
    ]);
    expect(t.blocks[1].potBefore).toBe(700);
    expect(t.blocks[1].lines).toEqual(['Mike checks', 'You bet 700 (all-in)', 'Mike calls 700 (all-in)']);
    expect(t.blocks[2].cards).toEqual(['Js']);
    expect(t.showdown).toEqual([
      'You show A♠ A♥ — Pair of Aces',
      'Mike shows K♣ K♦ — Pair of Kings',
    ]);
    expect(t.results).toEqual(['Main pot 2,100: You win', 'You +1,100', 'Mike -1,000', 'Ann -100']);
  });

  it('writes out a hand everyone folded', () => {
    let s = startNextHand(base());
    s = addActions(s, [A(1, 'fold'), A(2, 'fold')]);
    const t = handText(finishHand(s).record);
    expect(t.results).toEqual(['Ann wins 150', 'Mike -50', 'Ann +50']);
    expect(t.showdown).toEqual([]);
  });
});
