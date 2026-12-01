import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('the featured exhibit has a canvas and direct inspection control', () => {
  assert.match(page, /<canvas id="featured-art"/);
  assert.match(page, /<a id="inspect-feature"/);
  assert.match(page, /<a id="inspect-feature"[^>]*>\s*<div class="plate-field">/);
  assert.match(page, /id="feature-credit"/);
});

test('the panel viewer exposes its expression and share control', () => {
  assert.match(page, /<code id="panel-expression"/);
  assert.match(page, /<button id="copy-link"[^>]*>Copy link</);
});

test('social cards use a lightweight image shipped with the static site', () => {
  const image = page.match(/property="og:image" content="(\.\/src\/[^"#]+)"/)?.[1];
  assert.ok(image, 'relative preview image');
  assert.ok(statSync(new URL(`../${image}`, import.meta.url)).size <= 200_000);
  assert.match(page, /name="twitter:card" content="summary_large_image"/);
});
