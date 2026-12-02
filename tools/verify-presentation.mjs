// Run after npm run registry, using an existing local Playwright and Chromium.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = new URL('../', import.meta.url);
const catalogue = JSON.parse(await readFile(new URL('panels/index.json', root)));
for (const width of [375, 1440]) {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width, height: width === 375 ? 812 : 900 },
      reducedMotion: width === 375 ? 'reduce' : 'no-preference' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const [first, second, third] = catalogue.panels.filter(panel => panel.githubAuthor)
      .toSorted((a, b) => a.wallRank - b.wallRank);
    let rows = [first, { ...second, githubAuthor: undefined }];
    let unavailable = false;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://wall.test') return route.abort();
      if (url.pathname === '/panels/index.json') {
        return unavailable ? route.fulfill({ status: 503 }) :
          route.fulfill({ json: { ...catalogue, panels: rows } });
      }
      await route.fulfill({ path: new URL('.' + (url.pathname === '/' ? '/index.html' : url.pathname), root).pathname });
    });
    await page.clock.install();
    await page.goto('http://wall.test');
    await page.locator('.art-card').first().waitFor();
    const launch = page.getByRole('button', { name: 'Present wall' });
    assert.equal(await launch.count(), 1, 'Gallery has a presentation control');
    await launch.click();
    const wall = page.getByRole('dialog', { name: 'Live wall' });
    await wall.waitFor();
    const tiles = wall.locator('.wall-tile');
    assert.equal(await tiles.count(), 2);
    assert.equal(await tiles.first().getAttribute('href'),
      'https://github.com/msanchezgrice');
    assert.equal(await tiles.first().locator('span').innerText(), 'By @msanchezgrice');
    assert.equal(await tiles.nth(1).getAttribute('href'), null);
    assert.equal(await tiles.nth(1).locator('span').innerText(), 'By msanchezgrice');
    const bounds = await wall.boundingBox();
    assert.ok(bounds.width >= width - 1 && bounds.x === 0);
    assert.ok(await wall.evaluate(el => el.scrollWidth <= el.clientWidth));
    await wall.getByRole('button', { name: 'Recording mode' }).click();
    assert.equal(await wall.getByRole('button', { name: 'Close wall' }).isVisible(), false);
    await wall.getByRole('button', { name: 'Show controls' }).focus();
    await page.keyboard.press('Enter');
    await wall.getByRole('button', { name: 'Close wall' }).waitFor();
    rows = [second, { ...third, author: '~iris', githubAuthor: undefined }];
    await page.clock.fastForward(16000);
    const arrival = wall.getByRole('link', { name: /iris/ });
    await arrival.waitFor();
    assert.ok((await arrival.getAttribute('href')).endsWith('/by/~iris'));
    assert.equal(await tiles.count(), 2);
    if (width === 375) assert.equal(await arrival.evaluate(el => getComputedStyle(el).animationName), 'none');
    unavailable = true;
    await page.clock.fastForward(16000);
    await wall.getByRole('status').filter({ hasText: /retry/i }).waitFor();
    assert.equal(await tiles.count(), 2);
    unavailable = false;
    await wall.getByRole('button', { name: 'Recording mode' }).click();
    await arrival.focus();
    rows = [];
    await page.clock.fastForward(61000);
    await wall.getByText('Waiting for the first print').waitFor();
    const restore = wall.getByRole('button', { name: 'Show controls' });
    assert.ok(await restore.evaluate(el => document.activeElement === el));
    await page.keyboard.press('Enter');
    await wall.getByRole('button', { name: 'Close wall' }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await wall.isVisible(), false);
    assert.ok(await launch.evaluate(el => document.activeElement === el));
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width + 'px presentation checks passed');
    assert.equal(browser.contexts().length, 0);
  } finally { await browser.close(); }
}
