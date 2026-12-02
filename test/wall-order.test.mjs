import test from 'node:test';
import assert from 'node:assert/strict';
import { planReplay } from '../src/replay.js';
import { rankCatalogue } from '../tools/registry/registry-format.mjs';

test('wall order uses era, tier, current floor and installation date before slot ID', () => {
  const panel = (id, tier, addedAt, early = false) => ({ id, tier, addedAt, early });
  const panels = [
    panel('v003', 'showcase', '2026-01-08', true), panel('v031', 'showcase', '2026-01-02'),
    panel('v005', 'standard', '2026-01-05'), panel('v007', 'showcase', '2026-01-07'),
    panel('v001', 'showcase', null), panel('v006', 'showcase', '2026-01-09', true),
  ];
  const original = panels.map(p => p.id);
  const ranked = rankCatalogue(panels, new Set(['v006']));
  assert.deepEqual(ranked.map(p => p.id), ['v007', 'v031', 'v001', 'v005', 'v003', 'v006']);
  assert.deepEqual(panels.map(p => p.id), original);
  assert.deepEqual(rankCatalogue([], new Set()), []);
});

test('missing timeline rows take their place in history from the actual adding commit', () => {
  const rows = [
    { id: 'v007', addedAt: '2026-03-01T00:00:00Z' },
    { id: 'v030', addedAt: '2026-01-01T00:00:00Z' },
  ];
  const desk = { items: [{ item_id: 'v029', accepted_at: '2026-02-01T00:00:00Z' }] };
  assert.deepEqual(planReplay(rows, desk).steps.map(step => step.row.item_id), ['v030', 'v029', 'v007']);
});

test('the live index accepts a full wall and bounds both lists before layout', async () => {
  const { validCatalogue } = await import('../src/catalogue.js');
  const panels = Array(33).fill({});
  assert.ok(validCatalogue({ version: 1, panels }));
  assert.ok(validCatalogue({ version: 1, panels: [], openSlots: panels }));
  assert.equal(validCatalogue({ version: 1, panels: [...panels, {}] }), false);
  assert.equal(validCatalogue({ version: 1, panels: [], openSlots: [...panels, {}] }), false);
  assert.equal(validCatalogue({ version: 1, panels, openSlots: [{}] }), false);
  assert.equal(validCatalogue({ version: 1, panels: [], openSlots: 'bad' }), false);
});
