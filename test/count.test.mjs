import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wallCount, slotCountText } from '../src/count.js';

const ids = JSON.parse(readFileSync(new URL('../panels/index.json', import.meta.url))).panels.map(p => p.id);
const items = Array.from({ length: 30 }, (_, i) => {
  const item_id = 'v' + String(i + 4).padStart(3, '0');
  const merged = ['v004', 'v005', 'v006', 'v016', 'v021', 'v027'].includes(item_id);
  return { item_id, state: merged ? 'merged' : 'open', detail: { tier: i < 10 ? 'starter' : i < 20 ? 'standard' : 'showcase' } };
});
const board = { counters: { open: 24, merged: 6 }, items };

test('the count line separates founding panels from contributors and takes open and ticket numbers from the board', () => {
  const count = wallCount(['v001', 'v002', 'v003', 'v004', 'v005', 'v006', 'v016', 'v021', 'v027'], board);
  assert.equal(count.line, '9 panels built: 3 founding, 6 by contributors · 24 open of 30 slots');
  assert.equal(slotCountText(count, ''), '24 open of 30 slots');
  assert.equal(slotCountText(count, 'starter'), '7 open starter slots');
  assert.equal(slotCountText(count, 'showcase'), '9 open showcase slots');
});

test('contributors come from the board even when the published index lags behind it', () => {
  const ahead = { ...board, counters: { open: 23, merged: 7 } };
  assert.equal(wallCount(['v001', 'v002', 'v003', 'v004'], ahead).line, '10 panels built: 3 founding, 7 by contributors · 23 open of 30 slots');
});

test('without a desk read the line shows built and founding only, never open or ticket numbers', () => {
  for (const missing of [null, undefined, {}, { counters: { open: 'x' }, items: [] }]) {
    const count = wallCount(ids, missing);
    assert.doesNotMatch(count.line, /open|slot/);
    assert.match(count.line, /^\d+ panels built: 3 founding, \d+ by contributors$/);
    assert.equal(slotCountText(count, ''), '');
    assert.equal(slotCountText(count, 'starter'), '');
  }
  assert.equal(wallCount(['v001'], null).line, '1 panel built: 1 founding, 0 by contributors');
});

test('the live page states its open slots through the count helpers, not a local total', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /slotCountText\(countNow\(\), filter\.value\)/);
  assert.doesNotMatch(main, /' open slots'|· Removed|Historical impression/);
});
