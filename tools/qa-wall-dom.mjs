// Supplemental DOM interaction checks for hosts without a browser process.
// Native layout, paint, focus navigation and system preferences need browser QA.
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const width = Number(process.argv[2]);
if (!width) {
  for (const args of [['375'], ['1440'], ['375', 'offline-replay']]) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
} else {
  const { JSDOM } = createRequire(import.meta.url)('jsdom');
  const html = await readFile(new URL('index.html', root), 'utf8');
  const direct = process.argv[3] === 'offline-replay';
  const dom = new JSDOM(html, { url: 'http://localhost/shader-wall/' + (direct ? '?replay=1' : ''), pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: width });
  for (const key of ['document','location','history']) globalThis[key] = w[key];
  globalThis.window = w;
  globalThis.matchMedia = () => ({ matches: width === 375, addEventListener() {} });
  w.HTMLCanvasElement.prototype.getContext = () => ({ createImageData: () => ({ data: new Uint8ClampedArray(64*64*4) }), putImageData() {} });
  w.Element.prototype.animate = () => {};
  w.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
  w.HTMLDialogElement.prototype.close = function() { this.open = false; };
  const base = await json('panels/index.json'), timeline = await json('test/fixtures/wall-timeline.json');
  const slot = base.openSlots[0], id = slot.item_id;
  const arrival = new Date(Math.max(...base.panels.map(p => Date.parse(p.addedAt))) + 60000).toISOString();
  const panel = { ...base.panels[0], id, early: false, wallRank: 1, addedAt: arrival, title: 'A new print', author: '~loom', githubAuthor: undefined };
  let index = base, seq = 0, state, kind, offline = false, timelineReads = 0;
  const requests = [], timers = new Map();
  globalThis.setTimeout = (fn, ms) => { timers.set(fn, ms); return fn; };
  globalThis.clearTimeout = fn => timers.delete(fn);
  globalThis.fetch = async (href, options) => {
    assert.equal(options.credentials, 'omit');
    const url = new URL(href, location.href); requests.push(url);
    if (url.href === 'http://localhost/shader-wall/panels/index.json') return { ok: true, json: () => index };
    if (url.searchParams.get('action') === 'timeline') {
      timelineReads++; return { ok:!direct, json: () => timeline };
    }
    assert.equal(url.searchParams.get('action'), 'activity');
    if (offline) throw Error();
    const row = { item_id: id, title: slot.title, handle: '~loom', at:arrival };
    return { ok:true, json: () => ({ cursor:String(seq), live:state ? [{...row,state,since:row.at}] : [], events:kind ? [{...row,seq,kind}] : [] }) };
  };
  const $ = sel => document.querySelector(sel), all = sel => [...document.querySelectorAll(sel)];
  const wait = () => new Promise(r => setImmediate(r));
  const ids = () => all('.art-card').map(el => el.hash.slice(1));
  async function poll(st, event) {
    state = st; kind = event; seq++;
    const pending = [...timers.keys()];
    for (const fn of pending) { timers.delete(fn); await fn(); }
    await wait();
  }
  const fakeModule = `
    export function join(project, options) {
      window.presenceProject = project;
      options.onChange({enabled:true, count:2, selfKey:'self', visitors:[
        {key:'peer', x:.25, y:.75, slot:'v001', handle:'fern'},
        {key:'self', x:.5, y:.5, slot:'v001'}]});
      return {active:true, move(point){window.lastMove=point}, leave(){window.hasLeft=true}};
    }`;
  registerHooks({ resolve(specifier, context, next) {
    if (specifier === 'https://loopfunder.com/js/world-presence.js') {
      return { url: 'data:text/javascript,' + encodeURIComponent(fakeModule), shortCircuit:true };
    }
    return next(specifier, context);
  } });
  await import('../src/main.js');
  await wait();
  if (direct) {
    assert.equal(timelineReads, 1);
    assert.equal($('#scrubber').disabled, false);
    assert.match($('#history-note').textContent, /history unavailable/);
    assert.equal($('#play').textContent, 'Play');
    assert.deepEqual(ids(), []);
    assert.equal(w.presenceProject, undefined);
    assert.ok(!requests.some(url => url.searchParams.get('action') === 'activity'));
    const scrub = $('#scrubber');
    scrub.value = scrub.max;
    scrub.dispatchEvent(new w.Event('input'));
    assert.deepEqual(ids(), base.panels.toSorted((a, b) => a.wallRank - b.wallRank).map(p => p.id));
    $('#back-live').click(); await wait();
    assert.ok(requests.some(url => url.searchParams.get('action') === 'activity'));
    assert.equal(location.search, '');
    w.close();
    console.log('375px DOM configuration passed: direct offline replay, empty opening, final collection and return to polling');
    process.exit(0);
  }
  assert.deepEqual(ids(), base.panels.toSorted((a, b) => a.wallRank - b.wallRank).map(p => p.id));
  if (width === 375) {
    assert.equal(w.presenceProject, undefined);
    $('#visitors').click(); await wait();
  }
  assert.equal(w.presenceProject, 'shader-wall');
  assert.equal($('#people-count').textContent, '2 people here');
  assert.equal(all('.visitor-pin').length, 1);
  assert.equal($('.visitor-pin').closest('[data-slot]').dataset.slot, 'v001');
  for (const item of base.openSlots) {
    const card = $('.slot-card[data-slot="'+item.item_id+'"]');
    assert.equal(card.parentElement.id, 'slot-gallery', 'numbered open slot belongs in the workshop');
    card.querySelector('summary').focus();
    assert.equal(document.activeElement, card.querySelector('summary'));
    card.querySelector('summary').click();
    assert.ok(card.querySelector('details').open);
    assert.equal(card.querySelector('a').href, 'https://loopfunder.com/help-build/shader-wall?claim=' + item.item_id);
    assert.match(card.textContent, new RegExp(item.detail.tier));
    assert.match(card.textContent, new RegExp(item.detail.effort.minutes + ' min'));
    assert.equal(card.querySelector('img').src, new URL(item.detail.preview, location.href).href);
  }
  assert.ok(w.lastMove?.slot);
  $('#visitors').click();
  assert.equal(all('.visitor-pin').length, 0);
  assert.equal(w.hasLeft, true);
  $('#tier-filter').value = 'showcase';
  $('#tier-filter').dispatchEvent(new w.Event('change'));
  assert.equal(all('.slot-card').length, base.openSlots.filter(s => s.detail.tier === 'showcase').length);
  $('#tier-filter').value = '';
  $('#tier-filter').dispatchEvent(new w.Event('change'));
  const card = $('.slot-card[data-slot="'+id+'"]');
  for (const [next,event] of [['claimed','claimed'],['submitted','submitted'],['checked',null],['agreeing',null],[null,'released'],['claimed','claimed'],[null,'rejected'],[null,'accepted']]) {
    await poll(next,event);
    assert.equal(card.dataset.state,next || (event === 'accepted' ? 'accepted' : 'open'));
    assert.equal(card.querySelector('a').hidden, Boolean(next || event === 'accepted'));
    if (next && next !== 'agreeing') assert.match($('#activity-list').textContent, /~loom/);
    assert.ok(card.querySelector('details').open);
  }
  index = {...base, panels:[...base.panels,panel], openSlots:base.openSlots.slice(1)};
  offline = true; await poll();
  assert.match($('#activity-list').textContent, /A new print · Placed by ~loom/);
  $('.art-card[href="#'+id+'"]').click();
  assert.ok($('#viewer').open); assert.equal($('#panel-title').textContent,panel.title);
  history.replaceState(null,'','./'); w.dispatchEvent(new w.Event('hashchange'));
  assert.ok(!$('#viewer').open);
  index = base; offline = false; await poll(null,'removed');
  assert.deepEqual(ids(),base.panels.toSorted((a, b) => a.wallRank - b.wallRank).map(p => p.id));
  const liveCards = ids();
  $('#cycle').click();
  const easel = $('#inspect-feature').hash;
  $('#replay-link').click(); await wait();
  assert.equal(new URL(location.href).searchParams.get('replay'),'1');
  assert.deepEqual(ids(),[]); assert.ok($('#feature').hidden && $('#open-slots').hidden);
  const scrub = $('#scrubber');
  const seek = n => {scrub.value=n; scrub.dispatchEvent(new w.Event('input'));};
  let former = false;
  for (let i=0;i<=Number(scrub.max);i++) {seek(i);former ||= Boolean($('.former-print')) || /Removed/.test($('#replay-event').textContent); }
  assert.ok(!former); assert.deepEqual(ids(),liveCards); assert.equal($('#inspect-feature').hash,easel);
  for (const rate of [1,4,16]) {
    seek(0); $('#speed').value = String(rate); $('#speed').dispatchEvent(new w.Event('change'));
    $('#play').click(); assert.equal($('#play').textContent,'Pause');
    const timer = [...timers].find(([,ms]) => ms === 250 / rate)?.[0];
    assert.ok(timer, 'scheduled replay step'); timers.delete(timer); timer();
    assert.equal(scrub.value,'1'); $('#play').click();
  }
  $('#back-live').click(); await wait();
  assert.deepEqual(ids(),liveCards); assert.equal(document.activeElement,$('#replay-link'));
  $('#replay-link').click(); await wait(); $('#back-live').click(); await wait();
  assert.equal(timelineReads,1);
  assert.equal(new URL(location.href).searchParams.has('replay'),false);
  location.hash = id;
  w.dispatchEvent(new w.Event('hashchange'));
  assert.equal(document.activeElement.closest('[data-slot]').dataset.slot, id);
  Object.defineProperty(document, 'hidden', { configurable:true, value:true });
  document.dispatchEvent(new w.Event('visibilitychange'));
  assert.ok(![...timers.values()].some(ms => ms >= 15000));
  assert.ok(requests.some(url => url.searchParams.has('since')));
  console.log(width+'px DOM configuration passed: '+liveCards.length+' prints, '+base.openSlots.length+' slots, activity, offline publication, detail, replay controls, focus return and hidden polling');
  w.close();
}
