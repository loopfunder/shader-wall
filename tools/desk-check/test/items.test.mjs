import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { matchSlot, loadProject } from '../lib/common.mjs';
import { buildAllItems } from '../make-items.mjs';
import { PANEL_IDS, loadSpec } from '../panel.mjs';

const project = loadProject(new URL('../../../desk/project.json', import.meta.url));
const itemDir = new URL('../../../desk/items/', import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, itemDir), 'utf8'));

test('33 on-disk items match the generator, the exact slot range and the base spec loader', () => {
  const files = PANEL_IDS.map((id) => id + '.json');
  assert.deepEqual(readdirSync(itemDir).sort(), files);
  const items = files.map(load);
  assert.deepEqual(items, buildAllItems());
  assert.equal(project.slug, 'shader-wall');
  assert.equal(project.desk_bot_id, 363262555);
  assert.ok(project.protected.includes('panels/index.json'));
  assert.ok(project.protected.includes('tools/**'));
  assert.equal(matchSlot(project, 'panels/v000.json'), null);
  assert.equal(matchSlot(project, 'panels/v034.json'), null);
  assert.equal(matchSlot(project, 'panels/index.json'), null);
  assert.equal(new Set(items.map((item) => item.slot_path)).size, 33);
  for (const [i, item] of items.entries()) {
    assert.deepEqual(Object.keys(item).sort(), ['acceptance', 'brief', 'check_kind', 'depends_on', 'item_id', 'points', 'slot_path', 'spec', 'title']);
    assert.equal(matchSlot(project, item.slot_path)?.itemId, PANEL_IDS[i]);
    assert.ok(item.title.length >= 1 && item.title.length <= 120);
    assert.ok(item.brief.length <= 12000 && item.brief.includes('docs/FORMAT.md'));
    assert.ok(item.acceptance.length <= 8000 && item.acceptance.includes('ACCEPTED'));
    assert.ok(item.brief.includes(`node tools/desk-check/local.mjs ${item.slot_path}`));
    assert.deepEqual(loadSpec(itemDir.pathname, item.item_id), item.spec);
    assert.equal(item.check_kind, 'auto');
    assert.deepEqual(item.depends_on, []);
  }
});

test('work tiers contain ten slots apiece with independent bounds and point values', () => {
  const work = PANEL_IDS.slice(3).map((id) => load(id + '.json'));
  const tiers = [
    [10, 9, 4, 60], [20, 24, 5, 50], [30, 64, 6, 40],
  ];
  for (const [i, [points, max_nodes, min_colours, max_colour_percent]] of tiers.entries()) {
    for (const item of work.slice(i * 10, (i + 1) * 10)) {
      assert.equal(item.points, points);
      assert.deepEqual(item.spec, { max_nodes, min_colours, max_colour_percent });
    }
  }
  assert.equal(new Set(work.map((item) => item.title)).size, 30);
});

test('desk vocabulary has the requested words and plain two-sentence summary', () => {
  const words = JSON.parse(readFileSync(new URL('../../../desk/words.json', import.meta.url), 'utf8'));
  assert.equal(words.slug, 'shader-wall');
  assert.equal(words.item_one, 'panel slot');
  assert.equal(words.built_one, 'panel');
  assert.equal(words.whole_name, 'wall');
  assert.equal(words.site_label, 'See the wall');
  for (const [key, value] of Object.entries(words)) {
    if (key === 'summary') assert.match(value, /^[a-z0-9 -]+\. [a-z0-9 -]+\.$/i);
    else assert.match(value, key === 'site_label' ? /^[\w -]{1,40}$/ : /^[a-z0-9 -]{1,30}$/i);
  }
});
