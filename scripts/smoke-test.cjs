/*
 * Browser smoke test: plays real hands in a phone-sized browser and checks the results.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/smoke-test.cjs http://localhost:4173/
 *
 * Needs Playwright with Chromium available (require('playwright')).
 */
const { chromium } = require('playwright');

const URL = process.argv[2] || 'http://localhost:4173/';

function expect(label, actual, expected) {
  const ok = typeof expected === 'function' ? expected(actual) : actual === expected;
  if (!ok) throw new Error(`${label}: got ${JSON.stringify(actual)}, expected ${typeof expected === 'function' ? 'check to pass' : JSON.stringify(expected)}`);
  console.log(`  ✓ ${label}`);
}

async function newPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}

function helpers(page) {
  return {
    tap: (text, exact = false) => page.getByRole('button', { name: text, exact }).first().click(),
    pick: async (...cards) => {
      for (const c of cards) {
        await page.locator(`.sheet button.rank-btn[data-rank="${c[0]}"]`).click();
        await page.locator(`.sheet .suit-pop button[aria-label="${c}"]`).click();
      }
      await page.waitForSelector('.sheet', { state: 'detached' });
    },
    key: async (...ks) => {
      for (const k of ks) {
        await page.locator('.sheet-backdrop').last().locator('.keypad button', { hasText: new RegExp('^' + k + '$') }).click();
      }
    },
    who: async () => (await page.locator('.actionbar .who b').textContent()).trim(),
    toCall: async () => (await page.locator('.actionbar .who').textContent()).match(/([\d,]+) to call/)?.[1],
  };
}

async function cashHands(browser) {
  console.log('Cash game, 6 seats');
  const { ctx, page } = await newPage(browser);
  const { tap, pick, key, who, toCall } = helpers(page);
  await page.goto(URL);
  await page.waitForSelector('text=New session');
  await page.getByRole('button', { name: '6', exact: true }).first().click();
  await tap('Start session');
  await tap('Deal hand #1');
  await page.waitForSelector('.sheet >> text=Your cards');
  await pick('As', 'Kd');
  expect('UTG acts first', await who(), 'Seat 4');
  await tap('To you');
  expect('skip to you', await who(), 'Your turn');
  await page.waitForSelector('.coach-advice >> text=Raise to 250');
  expect('coach suggests a raise with AK on the button', (await page.locator('.btn.suggested').textContent()).includes('Raise'), true);
  await tap('Raise…');
  await page.locator('.sheet .presets button', { hasText: '3x' }).click();
  expect('SB owes 250', await toCall(), '250');
  await tap('Fold', true);
  await tap('Call');
  await page.waitForSelector('.sheet >> text=Flop');
  await pick('Ah', '7c', '2d');
  await page.waitForSelector('.coach-stats .v.good');
  console.log('  ✓ coach shows a win chance after the flop');
  expect('hand strength shown', await page.locator('.felt .made').textContent(), 'Pair of Aces');
  expect('BB acts first after the flop', await who(), 'Seat 3');
  await tap('Check', true);
  await tap('Bet…');
  await page.locator('.sheet .presets button', { hasText: '½ pot' }).click();
  expect('half-pot bet', await toCall(), '325');
  await tap('Raise…');
  await key('1', '5', '0', '0');
  await page.locator('.sheet button.primary').click();
  expect('keypad raise to 1,500', await toCall(), '1,175');
  await tap('Call');
  await page.waitForSelector('.sheet >> text=Turn');
  await pick('9s');
  await tap('Check', true);
  await tap('Check', true);
  await page.waitForSelector('.sheet >> text=Board');
  await pick('Kh');
  await tap('Bet…');
  await page.locator('.sheet .presets button', { hasText: /^Pot/ }).click();
  await tap('Call');
  await page.waitForSelector('text=Showdown');
  await page.locator('text=Show cards').click();
  await pick('Qs', 'Qd');
  expect('winner worked out', (await page.locator('.pot-box').textContent()).includes('You win'), true);
  await tap('Next hand');
  await page.waitForSelector('.sheet >> text=Your cards');
  await page.locator('.sheet-close').click();
  expect('button moved: UTG is now seat 5', await who(), 'Seat 5');
  await tap('Fold', true);
  await tap('Undo');
  expect('undo works', await who(), 'Seat 5');
  for (let i = 0; i < 5; i++) await tap('Fold', true);
  expect('uncontested winner', (await page.locator('.result-line').textContent()).includes('Seat 4 wins 150'), true);
  await tap('Finish and edit');
  await page.waitForSelector('text=Deal hand #3');
  const stacks = await page.locator('.table-seat b').allTextContents();
  // Hand 1: you win 5,500 from Seat 3 (and Seat 2's 50 blind). Hand 2: Seat 3's SB goes to Seat 4.
  expect('stacks after 2 hands', stacks.join(' '), '15,500 9,950 4,500 10,050 10,000 10,000');
  await page.reload();
  await page.waitForSelector('text=Deal hand #3');
  console.log('  ✓ state survives reload');
  await page.getByRole('button', { name: 'History' }).click();
  await page.waitForSelector('.list-item');
  expect('two hands in history', await page.locator('.list-item').count(), 2);
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(800);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('text=Deal hand #3', { timeout: 5000 });
  console.log('  ✓ works offline');
  expect('no page errors', page.errors.length, 0);
  await ctx.close();
}

async function tournamentSidePots(browser) {
  console.log('Tournament, 3 seats, antes, side pots');
  const { ctx, page } = await newPage(browser);
  const { tap, pick, key, who, toCall } = helpers(page);
  await page.goto(URL);
  await page.waitForSelector('text=New session');
  await tap('Tournament');
  await page.getByRole('button', { name: '3', exact: true }).first().click();
  await tap('Everyone');
  await page.locator('.field', { hasText: 'Ante per player' }).locator('button.input').click();
  await key('1', '0');
  await page.locator('.sheet button.primary').click();
  await tap('Start session');
  await page.locator('.table-seat', { hasText: 'Seat 2' }).click();
  await page.locator('.sheet .field', { hasText: 'Chips' }).locator('button.input').click();
  await key('5', '0', '0');
  await page.locator('.sheet-backdrop').last().locator('button.primary', { hasText: 'Save' }).click();
  await page.locator('.sheet input[placeholder="Seat 2"]').fill('Mike');
  await page.locator('.sheet button.primary', { hasText: 'Save' }).click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await tap('Deal hand #1');
  await pick('Ah', 'Ad');
  expect('pot with antes', await page.locator('.hand-head .pot').textContent(), 'Pot 105');
  await tap('All-in');
  expect('short stack call', await toCall(), '465');
  await tap('Call all-in');
  expect('big blind call', await toCall(), '1,440');
  await tap('Call all-in');
  await page.waitForSelector('.sheet >> text=Board');
  await pick('Ks', '7d', '7c', '2h', 'Qd');
  await page.locator('.sd-player', { hasText: 'Mike' }).locator('text=Show cards').click();
  await pick('Kd', 'Kc');
  await page.locator('.sd-player', { hasText: 'Seat 3' }).locator('text=Show cards').click();
  await pick('Qs', 'Qh');
  const pots = await page.locator('.pot-box').allTextContents();
  expect('main pot to Mike', pots[0].startsWith('Main pot · 1,500') && pots[0].includes('Mike wins'), true);
  expect('side pot to Seat 3', pots[1].startsWith('Side pot 1 · 2,000') && pots[1].includes('Seat 3 wins'), true);
  await tap('Finish and edit');
  await page.waitForSelector('text=Deal hand #2');
  expect('stacks after side pots', (await page.locator('.table-seat b').allTextContents()).join(' '), '0 1,500 2,000');
  expect('no page errors', page.errors.length, 0);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await cashHands(browser);
    await tournamentSidePots(browser);
    console.log('All smoke tests passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('SMOKE TEST FAILED:', e.message);
  process.exit(1);
});
