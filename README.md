# Poker Coach

A phone app (web app) for No-Limit Texas Hold'em. You tap in every move at the table; it keeps track
of the hand, the pot, side pots and whose turn it is. Coming next: the math, player profiles, and
advice on what to do.

**Open it:** https://mgyyo.github.io/Poker-Coach-/

## Put it on your phone

- **iPhone (Safari):** open the link, tap the Share button (square with an arrow), then
  **Add to Home Screen**.
- **Android (Chrome):** open the link, tap the ⋮ menu, then **Install app** or **Add to Home screen**.

After that it opens like a normal app and works without internet.

## How to use it

1. **Start a session.** Pick Cash game or Tournament, how many seats, the blinds (and ante), and who
   has the dealer button. You are always **Seat 1**; the other seats go clockwise from you
   (Seat 2 is on your left). Names are optional.
2. **Deal a hand.** Tap your two cards (one tap per card).
3. **Tap each move** as it happens. The highlighted player is the one whose turn it is.
   - **Fold / Check / Call** are one tap.
   - **Bet… / Raise…** opens a panel: tap a size (½ pot, 3x, Pot…) or type the exact amount.
     The keypad has **K** (thousand), **M** (million) and **BB** (big blinds) shortcuts.
   - **⏭ To you** jumps to your turn: everyone in between folds (or checks if nobody bet).
   - Tap any player to say "the action is on them" (same idea, for any player).
   - **↶ Undo** takes back the last move.
4. **Board cards:** the card picker pops up for the flop, turn and river. Tap the board any time to
   fix a card.
5. **Showdown:** tap **Show cards** for players who showed. If everyone's cards are known, the app
   works out the winner (and side pots). Otherwise tap who won.
6. **Next hand** saves the hand, updates everyone's chips and moves the dealer button.

Between hands you can tap any seat to change the name or chips, mark it empty or sitting out, or
give it the dealer button. Tap the blinds to change them (e.g. when tournament blinds go up).

**History** shows every hand with all the moves, the board, and who won.

## Your data

- Everything is stored **only on your phone**. Nothing is sent anywhere.
- Use **Settings → Save backup file** now and then (save it to Files / Google Drive, or email it to
  yourself). **Restore from a backup file** puts it back, e.g. on a new phone.
- Your Anthropic API key (for the AI coach, coming later) will be stored only on your phone and is
  never put in backups.

## For developers

React + TypeScript + Vite, installable PWA, IndexedDB storage. No server.

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (hand evaluator, betting engine, side pots, storage…)
npm run build      # production build in dist/
npm run smoke -- http://localhost:4173/   # browser test, against `npx vite preview`
```

- `src/poker/` — pure poker logic: cards, hand evaluator, betting engine (action order, min-raise,
  all-ins), side pots, showdown, bet sizes. All unit tested.
- `src/app/` — session flow (start/finish hands), app state, hand-history text.
- `src/storage/` — IndexedDB and backup files.
- `src/ui/` — screens.

Every push to `main` or a `claude/*` branch runs the tests, builds, and publishes to the `gh-pages`
branch (see `.github/workflows/deploy.yml`), which GitHub Pages serves.
