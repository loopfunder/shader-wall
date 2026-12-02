import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Wall, watch, stateLabel, relativeTime } from '../src/live.js';
import { planReplay } from '../src/replay.js';
import { presence, peers, focusPoint } from '../src/presence.js';

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/wall-' + name + '.json', import.meta.url)));
const timeline = fixture('timeline'), captured = fixture('activity');
const index = { panels: ['v001','v002','v003','v004','v005','v006'].map(id => ({ id, expression: 'x' })) };
const id = 'v007', since = '2026-12-01T17:00:00Z', name = '~loom';
const piece = { id, author: name, title: 'Folded bands', expression: 'x' };
const page = (seq, state, kind) => ({ now: since, cursor: String(seq),
  live: state ? [{ item_id: id, title: 'Print study', state, since, handle: state === 'agreeing' ? null : name }] : [],
  events: kind ? [{ item_id: id, seq, kind, at: since, handle: state === 'agreeing' ? null : name }] : [] });

test('live lease, review, publication, withdrawal and delayed replacement', () => {
  const wall = new Wall();
  wall.publish({ panels: [] });
  for (const [seq, state] of ['claimed', 'submitted', 'checked', 'agreeing'].entries()) {
    wall.activity(page(seq, state, seq < 2 ? state : null));
    assert.equal(stateLabel(wall.marker(id)), state === 'agreeing' ? 'Being checked' : seq ? 'Being checked · ~loom' : 'Claimed by ~loom');
  }
  wall.activity(page(5, null, 'accepted'));
  assert.equal(stateLabel(wall.marker(id)), 'Accepted · awaiting print');
  assert.deepEqual(wall.panels, []);
  wall.publish({ panels: [piece] });
  assert.deepEqual(wall.panels, [piece]);
  wall.activity(page(6, null, 'removed'));
  wall.activity(page(6, null, 'accepted')); // overlapping cursor
  assert.deepEqual(wall.panels, []);
  wall.activity(page(7, null, 'accepted'));
  assert.deepEqual(wall.panels, [], 'old pixels stay down until replacement is published');
  const next = { ...piece, expression: 'y' };
  wall.publish({ panels: [next] });
  assert.deepEqual(wall.panels, [next]);
});

test('an offline redeployment can refill a withdrawn slot from the published index', () => {
  const wall = new Wall();
  wall.publish({ panels: [piece] });
  wall.activity(page(1, null, 'removed'));
  wall.publish({ panels: [] });
  wall.publish({ panels: [piece] });
  assert.deepEqual(wall.panels, [piece]);
});

test('released and rejected slots reopen; offline index still supplies arrivals', () => {
  const wall = new Wall();
  for (const kind of ['released', 'rejected']) {
    wall.activity(page(1, 'claimed', 'claimed'));
    wall.activity(page(kind === 'released' ? 2 : 3, null, kind));
    assert.equal(wall.marker(id), null);
  }
  wall.publish({ panels: [] });
  wall.publish({ panels: [piece] }, Date.parse(since));
  assert.equal(relativeTime(wall.observed.get(id), Date.parse(since) + 120000), '2m ago');
  wall.publish({ panels: [] });
  assert.deepEqual(wall.panels, []);
  assert.equal(wall.observed.size, 0);
});

test('recorded desk history leaves the removed v004 out and shows its refill as an ordinary arrival', () => {
  const wall = new Wall();
  wall.publish(index); wall.activity(captured);
  assert.equal(wall.latest.get('v004').handle, '~sol-seed-f');
  assert.equal(stateLabel(wall.marker('v016')), 'Claimed by ~sol-seed-f');
  assert.equal(wall.panels.length, index.panels.length);
  const replay = planReplay(wall.panels, { items: timeline.items.toReversed() });
  assert.equal(replay.frame(0).count, 0);
  assert.ok(replay.steps.every(s => !s.row.removed_at), 'no removed installation is replayed');
  assert.ok(!replay.steps.some(s => s.row.handle === '~pilot-builder'));
  const v004 = replay.steps.filter(s => s.row.item_id === 'v004');
  assert.equal(v004.length, 1);
  assert.equal(v004[0].byline, 'Placed by ~sol-seed-f');
  for (let n = 0; n <= replay.steps.length; n++) {
    const frame = replay.frame(n);
    assert.equal(frame.former, undefined);
    assert.equal(frame.count, frame.panels.length);
  }
  const dates = replay.steps.filter(s => s.date).map(s => Date.parse(s.date));
  assert.deepEqual(dates, dates.toSorted((a, b) => a - b));
  assert.deepEqual(replay.frame(replay.steps.length).panels, wall.panels);
  assert.equal(replay.duration, Math.min(40000, replay.steps.length * 250));
  const offline = planReplay(wall.panels, null);
  assert.deepEqual(offline.frame(offline.steps.length).panels, wall.panels);
});

test('a slot removed twice and refilled replays once, as the refill', () => {
  const panels = [{ id: 'v004', author: 'x', title: 'Refill' }];
  const items = [
    { item_id: 'v004', handle: '~a', accepted_at: '2026-12-01T17:00:00Z', removed_at: '2026-12-01T18:00:00Z' },
    { item_id: 'v004', handle: '~b', accepted_at: '2026-12-01T19:00:00Z', removed_at: '2026-12-02T12:21:00Z' },
    { item_id: 'v004', handle: '~c', accepted_at: '2026-12-02T13:00:00Z', removed_at: null },
    { item_id: 'v009', handle: '~d', accepted_at: '2026-12-01T20:00:00Z', removed_at: '2026-12-02T12:21:00Z' },
  ];
  const replay = planReplay(panels, { items });
  assert.deepEqual(replay.steps.map(s => [s.row.item_id, s.row.handle]), [['v004', '~c']]);
  assert.deepEqual(replay.frame(1).panels, panels);
});

test('desk retry backs off, returns to 15 seconds and stops while hidden', async () => {
  const timers = new Map(), delays = [];
  let reads = 0, failures = 0;
  const enable = watch(async () => { if (++reads < 3) throw Error(); }, () => failures++, {
    schedule(fn, delay) { delays.push(delay); timers.set(fn, delay); return fn; }, cancel(fn) { timers.delete(fn); }
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  enable(true); await settle();
  for (let i = 0; i < 2; i++) {
    const fn = timers.keys().next().value;
    timers.delete(fn); fn(); await settle();
  }
  enable(false);
  assert.deepEqual(delays, [30000, 60000, 15000]);
  assert.equal(failures, 2); assert.equal(timers.size, 0);
});

test('optional presence filters self, limits points and leaves a pending join', async () => {
  const point = focusPoint(id, .5, .25), changes = [], moved = [];
  let leaves = 0, change, loads = 0;
  const api = { async join(slug, opts) {
    assert.equal(slug, 'shader-wall'); change = opts.onChange; return { active: true, move: p => moved.push(p), leave: () => leaves++ };
  } };
  const people = presence(state => changes.push(state), async () => { loads++; return api; });
  await people.enable(false); assert.equal(loads, 0);
  await people.enable(true); people.move(point); people.move(point);
  assert.deepEqual(moved, [{ slot: id, x: .5, y: 6.25 }]);
  change({ enabled: true, selfKey: 'self', count: 2, visitors: [
    { ...point, key: 'self' }, { ...point, key: 'peer', handle: '<tag>', x: 42 }] });
  assert.deepEqual(changes.at(-1), { count: 2, markers: [{ id, x: 1, y: .25, label: 'a visitor' }] });
  await people.enable(false);
  change({ enabled: true, visitors: [] }); assert.equal(changes.at(-1).count, null);
  assert.equal(leaves, 1);
  assert.equal(peers({ enabled: true, visitors: Array(100).fill({ ...point, key: 'other' }) }).markers.length, 50);
  await presence(() => {}, async () => { throw Error(); }).enable(true);
});

test('a reservation does not verify a GitHub login, but a PR and signed-in presence do', () => {
  assert.equal(stateLabel({ state: 'claimed', handle: 'fern' }), 'Claimed by fern');
  assert.equal(stateLabel({ state: 'submitted', handle: 'fern' }), 'Being checked · @fern');
  assert.equal(stateLabel({ state: 'checked', handle: '~fern' }), 'Being checked · ~fern');
  assert.equal(stateLabel({ state: 'agreeing', handle: 'fern' }), 'Being checked');
  const labels = peers({ enabled: true, visitors: ['fern', null, '@fern', '~fern'].map(handle =>
    ({ key: 'other', x: .5, y: .5, handle })) }).markers.map(m => m.label);
  assert.deepEqual(labels, ['@fern', 'a visitor', 'a visitor', 'a visitor']);
});

test('replay captions distinguish desk credits and offline Git authors', () => {
  const panels = [
    { id: 'v001', author: 'fern' }, { id: 'v002', author: 'fern', githubAuthor: { login: 'fern', id: 27 } },
  ];
  const items = [{ item_id: 'v001', handle: 'fern', accepted_at: since, removed_at: null }];
  const { steps } = planReplay(panels, { items });
  assert.deepEqual(steps.map(s => [s.row.item_id, s.byline]), [['v002', 'Placed by @fern'], ['v001', 'Placed by @fern']]);
  assert.deepEqual(planReplay([{ id: 'v001', author: 'fern' }], null).steps.map(s => s.byline), ['Placed by fern']);
});

test('a delayed presence join cannot restore markers or displace a newer session', async () => {
  let finish, left = 0, update;
  const started = new Promise(resolve => { update = resolve; });
  const changes = [];
  const client = presence(state => changes.push(state), async () => ({
    join(project, options) {
      update(options);
      return new Promise(resolve => { finish = resolve; });
    }
  }));
  const joining = client.enable(true);
  const { onChange } = await started;
  const leaving = client.enable(false);
  onChange({ enabled: true, count: 20, visitors: [] });
  finish({ active:true, move() {}, leave() { left++; } });
  await Promise.all([joining, leaving]);
  assert.equal(left, 1);
  assert.equal(changes.at(-1).count, null);
});
