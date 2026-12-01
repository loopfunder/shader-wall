import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PALETTE, compile, render } from '../src/paint.js';
import { checkPanel, loadSpec } from '../tools/desk-check/panel.mjs';

test('each seeded wall panel uses the exact pixel grid and palette from the judging interpreter', () => {
  for (const id of ['v001', 'v002', 'v003']) {
    const text = readFileSync(new URL(`../panels/${id}.json`, import.meta.url), 'utf8');
    const spec = loadSpec(new URL('../desk/items/', import.meta.url).pathname, id);
    const checked = checkPanel(text, { expectedId: id, spec });
    assert.equal(checked.ok, true, checked.errors.join(' '));
    const art = render(compile(JSON.parse(text).expression));
    assert.deepEqual(art, checked.image.pixels);
    assert.equal(art.length, 4096);
    assert.ok(art.every((colour) => PALETTE[colour] !== undefined));
  }
});

test('the page loads the wall and includes a native panel dialog and contribution link', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<main\b[^>]*id="wall"/);
  assert.match(html, /<dialog\b[^>]*aria-labelledby="panel-title"[^>]*aria-describedby="panel-description"/);
  assert.match(html, /href="https:\/\/loopfunder\.com\/help-build\/shader-wall">Add a piece with your own agent/);
  assert.match(html, /type="module" src="\.\/src\/main\.js"/);
});
