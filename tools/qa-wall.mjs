// Development only. Serve exactly the viewer's public URLs at a repository prefix
// via browser interception. External requests never leave this browser context.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const site = 'http://localhost/shader-wall/';
const read = path => readFile(new URL(path, root));
const require = createRequire(import.meta.url);
function driver() {
  try { return require('playwright'); } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    const path = execFileSync('python3', ['-c',
      "import pathlib, playwright; print(pathlib.Path(playwright.__file__).parent / 'driver/package')"], { encoding: 'utf8' }).trim();
    return require(path);
  }
}

// An explicit path can select an already installed headless shell.
const option = process.argv.indexOf('--chromium');
const executablePath = option < 0 ? undefined : process.argv.splice(option, 2)[1];
async function browserForWall() {
  const chromium = driver().chromium;
  const options = { executablePath, headless: true, args: ['--disable-background-networking'] };
  try { return await chromium.launch(options); } catch (error) {
    if (!error.message.includes("Executable doesn't exist")) throw error;
    return chromium.launch({ ...options, channel: 'chrome' });
  }
}

async function openWall(browser, { width, height = 840, reduced = true, remote, index, phoneTest = false }) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: reduced ? 'reduce' : 'no-preference',
    serviceWorkers: 'block' });
  const errors = [], requests = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    requests.push([route.request().method(), url.href]);
    if (route.request().method() !== 'GET') return route.abort();
    if (!url.href.startsWith(site)) {
      const reply = await remote?.(url);
      return reply ? route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, ...reply }) : route.abort();
    }
    const path = url.pathname.slice(new URL(site).pathname.length) || 'index.html';
    if (path === 'panels/index.json' && index) return route.fulfill({ json: await index() });
    if (!/^(?:index\.html|src\/[\w-]+\.(?:js|css|jpg|png|svg)|panels\/index\.json|thumbs\/(?:slot-)?v\d{3}\.svg)$/.test(path)
        && !(phoneTest && path === 'test/phone.html')) return route.fulfill({ status: 404, body: '' });
    try { await route.fulfill({ path: fileURLToPath(new URL(path, root)) }); }
    catch { await route.fulfill({ status: 404, body: '' }); }
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(7000);
  return { page, context, errors, requests };
}

// Optional browser interaction checks. All data changes are in memory.
import assert from 'node:assert/strict';
const base = JSON.parse(await read('panels/index.json'));
const history = JSON.parse(await read('test/fixtures/wall-timeline.json'));
const wallOrder = base.panels.toSorted((a, b) => a.wallRank - b.wallRank);
const publishedIds = wallOrder.map(p => p.id);
const timelineURL = 'https://loopfunder.com/api/desk?action=timeline&project=shader-wall';
const presenceURL = 'https://loopfunder.com/js/world-presence.js';
const fakePresence = `
export function join(slug, {onChange}) {
  window.joined = slug;
  onChange({enabled:true,selfKey:'self',count:2,visitors:[
    {key:'self',x:.5,y:.5,slot:'v001'}, {key:'peer',x:.25,y:.55,slot:'v001',handle:'fern'}]});
  return {active:true,move:p=>window.moved=p,leave:()=>window.left=true};
}`;
const ids = page => page.locator('.art-card').evaluateAll(cards => cards.map(a => a.hash.slice(1)));
const text = (page, sel) => page.locator(sel).innerText();
const seek = (page, step) => page.locator('#scrubber').evaluate((el, n) => { el.value = n; el.dispatchEvent(new Event('input')); }, step);
const within = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wall width');

async function interactions(browser, width) {
  let actor = '~loom';
  let index = base, seq = 1, state = null, kind = null, offline = false;
  const slot = base.openSlots[0], id = slot.item_id;
  const at = new Date(Math.max(...base.panels.map(p => Date.parse(p.addedAt))) + 60000).toISOString();
  const { page, context, errors, requests } = await openWall(browser, { width, reduced: width === 375,
    index: () => index, remote(url) {
      if (url.href === 'https://github.com/msanchezgrice' ||
          url.href === 'https://loopfunder.com/help-build/shader-wall/by/~sol-seed-f') {
        return { contentType: 'text/html', body: '<title>Profile destination</title>' };
      }
      if (url.href === timelineURL) return { json: history };
      if (url.href === presenceURL) return { contentType: 'text/javascript', body: fakePresence };
      if (url.origin !== 'https://loopfunder.com' || url.searchParams.get('action') !== 'activity') return;
      if (offline) return { status: 503, body: '' };
      const row = { item_id: id, handle: actor, title: slot.title };
      return { json: { now: at, cursor: String(seq),
        events: kind ? [{ ...row, seq, kind, at }] : [], live: state ? [{ ...row, state, since: at }] : [] } };
    } });
  try {
    await page.clock.install();
    await page.goto(site);
    await page.locator('.slot-card summary').first().waitFor();
    await within(page);
    assert.deepEqual(await ids(page), publishedIds);
    assert.equal(await page.locator('#inspect-feature').getAttribute('href'), '#' + publishedIds[0]);
    assert.deepEqual(await page.locator('#early-gallery .art-card').evaluateAll(els => els.map(el => el.hash.slice(1))),
      wallOrder.filter(p => p.early).map(p => p.id));
    const expectedName = p => p.githubAuthor ? '@' + p.githubAuthor.login : p.author;
    for (const panel of base.panels) {
      const credit = 'By ' + expectedName(panel);
      const art = page.locator('.art-card[href="#' + panel.id + '"]');
      assert.equal(await art.locator('.byline').innerText(), credit);
      await art.click();
      assert.equal(await text(page, '#panel-author'), credit);
      const destination = panel.githubAuthor ? 'https://github.com/' + panel.githubAuthor.login :
        panel.author.startsWith('~') ? 'https://loopfunder.com/help-build/shader-wall/by/' + panel.author : null;
      const authorLink = page.locator('#panel-author a');
      if (destination) assert.equal(await authorLink.getAttribute('href'), destination);
      else assert.equal(await authorLink.count(), 0);
      await page.locator('#close-panel').click();
      await page.waitForFunction(() => !document.querySelector('#viewer').open);
      assert.ok(await art.evaluate(el => el === document.activeElement));
    }
    for (const [i, panel] of wallOrder.entries()) {
      const feature = page.locator('#inspect-feature');
      assert.equal(await feature.getAttribute('href'), '#' + panel.id);
      assert.ok((await text(page, '#feature-credit')).startsWith('By ' + expectedName(panel) + ' · '));
      await feature.focus();
      await page.keyboard.press('Enter');
      assert.equal(await text(page, '#panel-author'), 'By ' + expectedName(panel));
      await page.keyboard.press('ArrowRight');
      assert.equal(await text(page, '#panel-title'), wallOrder[(i + 1) % wallOrder.length].title);
      await page.keyboard.press('ArrowLeft');
      assert.equal(await text(page, '#panel-title'), panel.title);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('#viewer').open);
      assert.ok(await feature.evaluate(el => el === document.activeElement));
      await page.locator('#cycle').click();
    }
    await page.locator('#inspect-feature').click();
    assert.ok((await text(page, '#feature-credit')).startsWith(await text(page, '#panel-author') + ' · '));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#viewer').open);
    for (const [id, destination] of [
      ['v001', 'https://github.com/msanchezgrice'],
      ['v004', 'https://loopfunder.com/help-build/shader-wall/by/~sol-seed-f'],
    ]) {
      await page.locator('#present-wall').click();
      assert.deepEqual(await page.locator('.wall-tile').evaluateAll(els => els.map(el => el.dataset.print)), publishedIds);
      await page.locator('#record-wall').click();
      for (const panel of base.panels) {
        const tile = page.locator('.wall-tile[data-print="' + panel.id + '"]');
        assert.equal(await tile.locator('span').innerText(), 'By ' + expectedName(panel));
      }
      await page.locator('.wall-tile[data-print="' + id + '"]').click();
      await page.waitForURL(destination);
      assert.equal(await page.title(), 'Profile destination');
      await page.goBack();
      await page.locator('.art-card').first().waitFor({ state: 'attached' });
      if (await page.locator('#presentation').isVisible()) {
        if (await page.locator('#restore-wall').isVisible()) await page.locator('#restore-wall').click();
        await page.locator('#close-wall').click();
      }
    }
    assert.equal(await page.locator('.slot-card').count(), base.openSlots.length);
    for (const item of base.openSlots) {
      const card = page.locator('.slot-card[data-slot="' + item.item_id + '"]');
      assert.equal(await card.evaluate(el => el.parentElement.id), 'slot-gallery');
      assert.equal(await card.locator('a').getAttribute('href'), 'https://loopfunder.com/help-build/shader-wall?claim=' + item.item_id);
      assert.match(await card.textContent(), new RegExp(item.detail.tier));
      assert.ok((await card.textContent()).includes(item.detail.effort.minutes + ' min · ' + item.detail.effort.model + ' effort'));
      assert.equal(await card.locator('img').getAttribute('src'), item.detail.preview);
    }
    if (width === 375) {
      assert.equal(requests.filter(([, url]) => url === presenceURL).length, 0);
      await page.getByRole('button', { name: 'Show visitors' }).click();
    }
    await page.waitForFunction(() => window.joined === 'shader-wall');
    assert.equal(await page.locator('.visitor-pin').getAttribute('aria-label'), '@fern at V001');
    assert.equal(await text(page, '#people-count'), '2 people here');
    const card = page.locator('.slot-card[data-slot="' + id + '"]');
    await card.locator('summary').focus(); await page.keyboard.press('Enter');
    assert.ok(await card.getByRole('link', { name: /Claim this spot/ }).isVisible());
    await page.waitForFunction(id => window.moved?.slot === id, id);
    assert.equal(Math.floor(await page.evaluate(() => window.moved.y)), Number(id.slice(1)) - 1);
    await page.getByRole('button', { name: 'Hide visitors' }).click();
    assert.equal(await page.locator('.visitor-pin').count(), 0);
    await page.selectOption('#tier-filter', 'showcase');
    assert.equal(await page.locator('.slot-card').count(), base.openSlots.filter(s => s.detail.tier === 'showcase').length);
    await page.selectOption('#tier-filter', '');
    async function tick(next, event) {
      seq++; state = next; kind = event;
      await page.clock.fastForward(16000);
      await page.waitForFunction(() => document.readyState === 'complete');
    }
    actor = 'fern';
    for (const [next, label] of [['claimed', 'Claimed by fern'], ['submitted', 'Being checked · @fern']]) {
      await tick(next, next);
      await card.getByText(label, { exact: true }).waitFor();
      assert.ok((await text(page, '#activity-list')).includes(label));
    }
    actor = '~loom';
    for (const [next, event] of [['claimed','claimed'], ['submitted','submitted'], ['checked',null], ['agreeing',null], [null,'released'], ['claimed','claimed'], [null,'rejected'], [null,'accepted']]) {
      await tick(next, event);
      await page.waitForFunction(([id, label]) => document.querySelector('.slot-card[data-slot="'+id+'"]').dataset.state === label,
        [id, next || (event === 'accepted' ? 'accepted' : 'open')]);
      assert.equal(await card.locator('a').isVisible(), !next && event !== 'accepted');
      if (next) {
        if (next !== 'agreeing') assert.match(await text(page, '#activity-list'), /~loom/);
        assert.match(await card.locator('summary').innerText(), next === 'claimed' ? /Claimed by ~loom/ : /Being checked/);
        if (width === 375) assert.equal(await card.evaluate(el => el.getAnimations().length), 0);
      }
    }
    const panel = { ...base.panels[0], id, early: false, wallRank: 1, addedAt: at, githubAuthor: undefined, title: 'Fresh impression', author: '~loom' };
    index = { ...base, panels: [...base.panels, panel], openSlots: base.openSlots.slice(1) };
    offline = true;
    await page.clock.fastForward(16000);
    await page.locator('.art-card[href="#'+id+'"]').waitFor();
    assert.match(await text(page, '#activity-list'), /Fresh impression · Placed by ~loom/);
    assert.match(await text(page, '.art-card[href="#'+id+'"]'), /Placed by ~loom/);
    await page.locator('.art-card[href="#'+id+'"]').click();
    assert.equal(await text(page, '#panel-title'), panel.title);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#viewer').open);
    index = base; offline = false; seq++; kind = 'removed';
    await page.clock.fastForward(31000);
    await card.waitFor(); assert.deepEqual(await ids(page), publishedIds);
    const liveSlots = await page.locator('.slot-card').count();
    await page.locator('#replay-link').click();
    await page.waitForFunction(() => !document.querySelector('#scrubber').disabled);
    if (width === 1440) await page.locator('#play').click(); // pause autoplay
    await seek(page, 0);
    assert.deepEqual(await ids(page), []); assert.ok(await page.locator('#feature').isHidden());
    assert.ok(await page.locator('#open-slots').isHidden());
    for (const speed of ['4','16','1']) await page.selectOption('#speed', speed);
    await page.locator('#play').click(); await page.clock.fastForward(280);
    await page.locator('#play').click(); assert.ok(Number(await page.inputValue('#scrubber')) > 0);
    const max = Number(await page.locator('#scrubber').getAttribute('max'));
    const formerAt = Date.parse(history.items.find(r => r.removed_at).accepted_at);
    const formerStep = base.panels.filter(p => Date.parse(p.addedAt) < formerAt &&
      !history.items.some(r => r.item_id === p.id && !r.removed_at)).length + 1;
    await seek(page, 1);
    assert.match(await text(page, '#replay-event'), /Placed by @msanchezgrice/);
    await seek(page, formerStep);
    assert.match(await text(page, '.former-print'), /Placed by ~pilot-builder/);
    assert.match(await text(page, '#replay-event'), /Placed by ~pilot-builder/);
    await seek(page, formerStep + 1); assert.equal(await page.locator('.former-print').count(), 0);
    await seek(page, max); assert.deepEqual(await ids(page), publishedIds);
    assert.equal(await page.locator('.slot-card').count(), liveSlots);
    const liveEasel = await page.locator('#inspect-feature').getAttribute('href');
    await page.locator('#cycle').click();
    await page.locator('#back-live').click();
    assert.equal(await page.locator('#inspect-feature').getAttribute('href'), liveEasel,
      'returning from the final replay frame restores the live easel');
    assert.ok(!page.url().includes('replay=1'));
    assert.ok(await page.locator('#replay-link').evaluate(el => document.activeElement === el));
    await page.locator('#replay-link').click(); await page.locator('#back-live').click();
    assert.equal(requests.filter(([,url]) => url === timelineURL).length, 1);
    assert.ok(requests.some(([,url]) => /&since=/.test(url)));
    assert.ok(requests.every(([method]) => method === 'GET'));
    await within(page); assert.deepEqual(errors, []);
    console.log(width + 'px: all ' + base.panels.length + ' print bylines, profile clicks and returns, recording, effort, lease/PR markers, presence and replay passed');
  } finally { await context.close(); }
}

for (const width of [375, 1440]) {
  const browser = await browserForWall();
  try {
    await interactions(browser, width);
    assert.equal(browser.contexts().length, 0);
  } finally { await browser.close(); }
}
const browser = await browserForWall();
try {
  const { page, context, errors } = await openWall(browser, { width:375, phoneTest:true });
  try {
    await page.goto(site + '?replay=1');
    await page.waitForFunction(() => !document.querySelector('#scrubber').disabled);
    assert.match(await text(page, '#history-note'), /history unavailable/);
    await page.locator('#back-live').click();
    await page.goto(site + '#' + base.openSlots[0].item_id);
    await page.waitForFunction(() => document.activeElement.matches('.slot-card summary'));
    await page.goto(site + 'test/phone.html');
    await page.waitForFunction(() => /^(PASS|FAIL)/.test(document.querySelector('#result').textContent));
    assert.equal(await text(page, '#result'), 'PASS');
    assert.deepEqual(errors, []);
    console.log('Offline replay deep link, slot deep link and original 320/375 phone checks passed');
  } finally { await context.close(); }
  assert.equal(browser.contexts().length, 0);
} finally { await browser.close(); }
