import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import * as registry from '../tools/registry/registry-format.mjs';
import { compile, render, PALETTE } from '../src/paint.js';

test('filling and reopening a slot refreshes its artwork and stable preview', async t => {
  assert.equal(typeof registry.illustrateCatalogue, 'function');
  const dir = mkdtempSync(join(tmpdir(), 'shader-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const item = { item_id: 'v007', detail: { tier: 'starter', preview: 'thumbs/slot-v007.svg' } };
  const panel = { id: 'v007', title: 'Wave study', expression: ['add', 'x', ['sin', 'y']] };
  const read = name => readFileSync(join(dir, 'thumbs', name), 'utf8');
  const illustrate = panels => registry.illustrateCatalogue({ panels }, [item], dir);
  assert.deepEqual(illustrate([]).openSlots, [item]);
  const ghost = read('slot-v007.svg');
  assert.match(ghost, /starter/i);
  assert.match(ghost, /v007/i);
  const index = illustrate([panel]);
  assert.deepEqual(index.openSlots, []);
  assert.equal(index.panels[0].preview, 'thumbs/v007.svg');
  assert.equal(index.panels[0].tier, 'starter');
  const art = read('v007.svg');
  assert.equal(read('slot-v007.svg'), art);
  assert.ok(Buffer.byteLength(art) < 20000);
  const png = Buffer.from(art.match(/base64,([^"]+)/)[1], 'base64');
  const chunks = {};
  for (let i = 8; i < png.length;) {
    const len = png.readUInt32BE(i);
    chunks[png.toString('ascii', i + 4, i + 8)] = png.subarray(i + 8, i + 8 + len);
    i += len + 12;
  }
  assert.deepEqual([...chunks.PLTE], PALETTE.flatMap(hex => [...Buffer.from(hex.slice(1), 'hex')]));
  const rows = inflateSync(chunks.IDAT);
  const pixels = render(compile(panel.expression));
  for (let y = 0; y < 64; y++) {
    assert.equal(rows[y * 65], 0);
    assert.deepEqual([...rows.subarray(y * 65 + 1, y * 65 + 65)], [...pixels.slice(y * 64, (y + 1) * 64)]);
  }
  illustrate([]);
  assert.equal(read('slot-v007.svg'), ghost);
  assert.equal(existsSync(join(dir, 'thumbs/v007.svg')), false);
});
