import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { matchSlot, loadProject } from '../lib/common.mjs';
import { buildAllItems } from '../make-items.mjs';
import { slotStudy } from '../slot-studies.mjs';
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
    assert.deepEqual(Object.keys(item).sort(), ['acceptance', 'brief', 'check_kind', 'depends_on', 'detail', 'item_id', 'points', 'slot_path', 'spec', 'title']);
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
    ['starter', 1, 9, 4, 60, 12, 8, 256, 164, 'light'],
    ['standard', 3, 24, 5, 50, 96, 24, 384, 205, 'standard'],
    ['showcase', 6, 64, 6, 40, 192, 40, 512, 246, 'heavy'],
  ];
  for (const [i, tier] of tiers.entries()) {
    const [name, points, max_nodes, min_colours, max_colour_percent,
      min_patch_shapes, min_junction_blocks, min_quiet_quads, min_distance, model] = tier;
    for (const item of work.slice(i * 10, (i + 1) * 10)) {
      assert.equal(item.points, points);
      assert.equal(item.detail.tier, name);
      assert.equal(item.detail.effort.model, model);
      assert.deepEqual(item.spec, { max_nodes, min_colours, max_colour_percent,
        min_patch_shapes, min_junction_blocks, min_quiet_quads, min_distance });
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

test('each detail fits the publishing schema and has an individual commission', () => {
  const summaries = new Set();
  for (const item of buildAllItems()) {
    const { detail } = item;
    assert.deepEqual(Object.keys(detail).sort(), ['effort', 'needs', 'preview', 'summary', 'tier']);
    assert.deepEqual(Object.keys(detail.effort).sort(), ['minutes', 'model', 'why']);
    assert.ok(detail.summary.length >= 20 && detail.summary.length <= 600);
    assert.ok(!summaries.has(detail.summary));
    summaries.add(detail.summary);
    assert.ok(['starter', 'standard', 'showcase'].includes(detail.tier));
    assert.equal(detail.preview, `thumbs/slot-${item.item_id}.svg`);
    assert.ok(Number.isInteger(detail.effort.minutes) && detail.effort.minutes >= 1 && detail.effort.minutes <= 600);
    assert.ok(detail.effort.why.length > 0 && detail.effort.why.length <= 200);
    assert.doesNotMatch(detail.effort.why, /[\r\n]/);
    assert.ok(detail.needs.length >= 1 && detail.needs.length <= 8);
    for (const line of detail.needs) {
      assert.ok(line.length > 0 && line.length <= 120);
      assert.doesNotMatch(line, /[\r\n]/);
    }
    assert.ok(Buffer.byteLength(JSON.stringify(item, null, 2) + '\n') <= 4096);
  }
});

test('slot studies return distinct, deterministic 32-square ink samples at double size', () => {
  const seen = new Set();
  for (const item of buildAllItems()) {
    const pixels = slotStudy(item.item_id);
    assert.ok(pixels instanceof Uint8Array);
    assert.equal(pixels.length, 4096);
    assert.deepEqual(slotStudy(item.item_id), pixels);
    assert.equal(new Set(pixels).size, 8);
    let horizontal = 0;
    let vertical = 0;
    for (let y = 0; y < 64; y += 2) {
      for (let x = 0; x < 64; x += 2) {
        const i = y * 64 + x;
        const ink = pixels[i];
        assert.ok(ink <= 7);
        assert.equal(pixels[i+1], ink);
        assert.equal(pixels[i+64], ink);
        assert.equal(pixels[i+65], ink);
        if (x && pixels[i-2] !== ink) horizontal++;
        if (y && pixels[i-128] !== ink) vertical++;
      }
    }
    assert.ok(horizontal >= 32 && vertical >= 32);
    seen.add(Buffer.from(pixels).toString('base64'));
  }
  assert.equal(seen.size, buildAllItems().length);
});
