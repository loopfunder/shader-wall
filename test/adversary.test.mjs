import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile, render } from '../src/paint.js';
import { checkPanel } from '../tools/desk-check/panel.mjs';

const n = 64;
const area = n * n;
const rule = { max_nodes: 64, min_colours: 4, max_colour_percent: 60 };
const basePanel = { id: 'v024', title: 'Woven tides', description: 'Blue and coral bands cross.', expression: ['add', 'x', 'y'] };
const judge = (expression, spec = rule, existing = []) =>
  checkPanel(JSON.stringify({ ...basePanel, expression }), { expectedId: basePanel.id, spec, existing });

// Calculate a whole plane per subtree. Use the mathematical definition of
// remainder and derive the sine samples directly from the format.
const mod = (v, d) => v - d * Math.floor(v / d);
const operations = {
  add: (a, b) => a + b,
  mul: (a, b) => Math.trunc(a * b / 256),
  abs: Math.abs,
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b),
  mix: (a, b, t) => t <= 0 ? a : t >= 256 ? b : Math.trunc(a + (b - a) * t / 256),
  sin: a => Math.round(256 * Math.sin(Math.PI * Math.floor(mod(a, 256) / 4) / 32)),
  mod,
};
function raster(tree) {
  let nodes = 0;
  function plane(node) {
    nodes++;
    if (Array.isArray(node)) {
      const [op, ...args] = node;
      const [a, b, t] = args.map(plane);
      return a.map((v, i) => Math.min(8192, Math.max(-8192, operations[op](v, b?.[i], t?.[i]))));
    }
    return Int16Array.from({ length: area }, (_, i) => {
      if (node === 'x') return 8 * (i % n) - 252;
      if (node === 'y') return 8 * Math.floor(i / n) - 252;
      return node;
    });
  }
  const pixels = Uint8Array.from(plane(tree), v => Math.floor(mod(v, 256) / 32));
  return { nodes, pixels };
}

function histogram(values) {
  const bins = Array(8).fill(0);
  for (const v of values) bins[v]++;
  return bins;
}
function describe(pixels) {
  const counts = histogram(pixels);
  const lines = Array.from({ length: n }, (_, y) => pixels.slice(y * n, (y + 1) * n));
  const deficit = line => n - Math.max(...histogram(line));
  const coarse = [];
  for (let y = 0; y < n; y += 8) {
    for (let x = 0; x < n; x += 8) {
      coarse.push(...histogram(lines.slice(y, y + 8).flatMap(row => Array.from(row.slice(x, x + 8)))));
    }
  }
  return {
    pixels, counts, coarse, colours: counts.filter(c => c >= 41).length,
    largest_count: Math.max(...counts),
    changes_x: lines.reduce((s, row) => s + deficit(row), 0),
    changes_y: lines.reduce((s, _, x) => s + deficit(lines.map(row => row[x])), 0),
  };
}

// Drive the eight orientations by successively rotating a matrix, then
// reflecting it. Compare actual colours for each viable translation.
function turn(p, side, stride, flip) {
  const out = new Uint8Array(p.length);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const from = (flip ? y * side + side - 1 - x : (side - 1 - x) * side + y) * stride;
      out.set(p.slice(from, from + stride), (y * side + x) * stride);
    }
  }
  return out;
}
function copy(a, b) {
  const sorted = counts => Array.from(counts).sort((x, y) => x - y);
  const sameSizes = sorted(a.counts).join() === sorted(b.counts).join();
  // The L1 distance between whole-image histograms bounds block distance below.
  if (!sameSizes && a.counts.reduce((s, v, c) => s + Math.abs(v - b.counts[c]), 0) > 244) return false;
  let blocks = a.coarse, pixels = a.pixels;
  for (let k = 0; k < 8; k++) {
    let distance = 0;
    for (let j = 0; j < blocks.length; j++) distance += Math.max(0, blocks[j] - b.coarse[j]);
    if (distance <= 122) return true;
    if (sameSizes) {
      for (let dy = 0; dy < n; dy++) {
        for (let dx = 0; dx < n; dx++) {
          const forward = Array(8), reverse = Array(8);
          const matches = b.pixels.every((v, i) => {
            const c = pixels[((Math.floor(i / n) + dy) % n) * n + ((i % n + dx) % n)];
            if (forward[c] === undefined && reverse[v] === undefined) {
              forward[c] = v;
              reverse[v] = c;
            }
            return forward[c] === v;
          });
          if (matches) return true;
        }
      }
    }
    blocks = turn(blocks, 8, 8, k === 3);
    if (sameSizes) pixels = turn(pixels, n, 1, k === 3);
  }
  return false;
}

function* expressions() {
  let state = 170119;
  const integer = limit => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * limit);
  };
  const names = Object.keys(operations);
  const tree = depth => {
    if (!depth || integer(4) === 0) return ['x', 'y', integer(16385) - 8192][integer(3)];
    const name = names[integer(names.length)];
    const a = tree(depth - 1);
    if (name === 'abs' || name === 'sin') return [name, a];
    if (name === 'mod') return [name, a, 1 + integer(8192)];
    const b = tree(depth - 1);
    return name === 'mix' ? [name, a, b, tree(depth - 1)] : [name, a, b];
  };
  const unique = new Set();
  while (unique.size < 600) {
    const i = unique.size;
    const expr = i % 2 ? tree(3) : ['add', ['sin', ['mul', 1 + integer(2048), 'x']], ['add', 'y', tree(2)]];
    const key = JSON.stringify(expr);
    if (unique.has(key)) continue;
    unique.add(key);
    yield expr;
  }
}

const seedIds = ['v001', 'v002', 'v003'];
const seeds = seedIds.map(id => {
  const file = JSON.parse(readFileSync(new URL('../panels/' + id + '.json', import.meta.url)));
  return { name: id + '.json', ...describe(raster(file.expression).pixels) };
});

test('independent plane evaluator, raster statistics and archive decision on 600 distinct trees', t => {
  let accepted = 0, total = 0;
  const tiers = [[9, 4, 60], [24, 5, 50], [64, 6, 40]];
  for (const tree of expressions()) {
    const [max_nodes, min_colours, max_colour_percent] = tiers[total++ % tiers.length];
    const { nodes, pixels } = raster(tree);
    // Compare even rasters whose quality or item budget will reject the file.
    assert.deepEqual(render(compile(tree)), pixels, JSON.stringify(tree));
    const a = describe(pixels);
    const expected = nodes <= max_nodes && a.colours >= min_colours &&
      a.largest_count <= Math.floor(area * max_colour_percent / 100) &&
      Math.min(a.changes_x, a.changes_y) >= 512 && !seeds.some(b => copy(a, b));
    const result = judge(tree, { max_nodes, min_colours, max_colour_percent }, seeds);
    assert.equal(result.ok, expected, JSON.stringify(tree));
    if (expected) {
      accepted++;
      assert.deepEqual(result.image.pixels, pixels);
      const { colours, largest_count, changes_x, changes_y } = a;
      assert.deepEqual(result.stats, { nodes, colours, largest_count, changes_x, changes_y });
    }
  }
  assert.ok(accepted > 100 && total - accepted > 100);
  t.diagnostic(total + ' cases, ' + accepted + ' accepted, ' + (total - accepted) + ' rejected');
});

test('every orientation combined with a torus shift and palette phase is a copy', () => {
  const tree = JSON.parse(readFileSync(new URL('../panels/v002.json', import.meta.url))).expression;
  const a = describe(raster(tree).pixels);
  let oriented = a.pixels;
  for (let k = 0; k < 8; k++) {
    const b = describe(oriented.map((_, i) => {
      const x = (i % n + 63 - k) % n, y = (Math.floor(i / n) + k + 1) % n;
      return (oriented[y * n + x] + k) % 8;
    }));
    assert.equal(copy(a, b), true);
    assert.match(judge(tree, rule, [b]).errors[0], /too close/);
    oriented = turn(oriented, n, 1, k === 3);
  }
});

test('aligned histogram distance rejects through 122 and accepts 123', () => {
  const tree = basePanel.expression;
  const a = describe(raster(tree).pixels);
  for (const edits of [121, 122, 123]) {
    const pixels = a.pixels.slice();
    let changed = 0;
    for (let i = 0; changed < edits; i++) {
      if (pixels[i] === 0) { pixels[i] = 1; changed++; }
    }
    const b = describe(pixels);
    assert.equal(copy(a, b), edits <= 122);
    assert.equal(judge(tree, rule, [b]).ok, edits > 122);
  }
});

test('metadata accepts Unicode prose and rejects domain-shaped text consistently', () => {
  for (const field of ['title', 'description']) {
    const check = value => checkPanel(JSON.stringify({ ...basePanel, [field]: value }),
      { expectedId: basePanel.id, spec: rule }).ok;
    const max = field === 'title' ? 60 : 160;
    for (const v of ['7', '𐐀'.repeat(max), 'Amélie’s print (2), 1.5 - blue!?', "O'Keeffe. Coral", 'e.g. a wave']) {
      assert.equal(check(v), true, field + ' ' + v);
    }
    for (const v of ['', 'a'.repeat(max + 1), ' art', 'art ', 'a\nb', 'a\u200db', 'a💧', '1\u20e3', '́Wave',
      'www.', 'example.com', 'example.museum', 'example.fr', '例子.中国', '127.0.0.1']) {
      assert.equal(check(v), false, field + ' ' + v);
    }
  }
});

test('the file, number and nesting limits include their legal endpoints', () => {
  const run = text => checkPanel(text, { expectedId: basePanel.id, spec: rule });
  const text = JSON.stringify({ ...basePanel, title: '織布' });
  const padded = text + ' '.repeat(4096 - Buffer.byteLength(text));
  for (const size of [4095, 4096, 4097]) assert.equal(run(padded.slice(0, -1) + ' '.repeat(size - 4095)).ok, size <= 4096);
  const expr = basePanel.expression;
  for (const v of [-8193, -8192, 8192, 8193]) {
    assert.equal(judge(['add', expr, ['mul', 0, v]]).ok, Math.abs(v) <= 8192);
  }
  for (const v of [0, 1, 8192, 8193]) {
    assert.equal(judge(['add', expr, ['mod', 0, v]]).ok, v === 1 || v === 8192);
  }
  let deep = expr;
  // add and its leaves start at levels 1 and 2.
  for (let depth = 3; depth <= 17; depth++) {
    deep = ['add', deep, 0];
    if (depth >= 15) assert.equal(judge(deep).ok, depth <= 16);
  }
  for (const key of ['constructor', '__proto__', 'prototype']) {
    assert.match(run(text.replace('"id":', JSON.stringify(key) + ':0,"id":')).errors[0], /forbidden key/);
  }
  const marked = JSON.stringify({ ...basePanel, expression: ['add', expr, 0] });
  for (const token of ['0.0', '0E0', '+0', '00', '-00']) {
    assert.equal(run(marked.replace(',0]', ',' + token + ']')).ok, false);
  }
  assert.equal(run(marked.replace(',0]', ',-0]')).ok, true);
  assert.equal(run('['.repeat(2000) + ']'.repeat(2000)).ok, false);
});

test('the node budget includes the root at each tier', () => {
  // Split neutral additions evenly to keep depth comfortably within 16.
  function zero(nodes) {
    if (nodes === 1) return 0;
    if (nodes === 2) return ['abs', 0];
    const left = Math.floor((nodes - 1) / 2);
    return ['add', zero(left), zero(nodes - 1 - left)];
  }
  for (const max_nodes of [9, 24, 64]) {
    for (const delta of [-1, 0, 1]) {
      const nodes = max_nodes + delta;
      const result = judge(['add', basePanel.expression, zero(nodes - 4)], { ...rule, max_nodes });
      assert.equal(result.ok, delta <= 0);
      if (result.ok) assert.equal(result.stats.nodes, nodes);
    }
  }
});

// Row-major rank is 0..4095 on the documented sample grid. mix selects
// exactly the first k samples, so both sides of a threshold differ by one pixel.
function prefix(k, across = 'x', down = 'y') {
  const rank = ['add', ['mul', 32, ['add', across, 252]], ['mul', 2048, ['add', down, 252]]];
  return ['mul', 2048, ['mul', 8192, ['add', k, ['mul', -256, rank]]]];
}

test('41 qualifying pixels, all three share caps and both 512-pixel axis floors', () => {
  for (const [min_colours, max_colour_percent] of [[4, 60], [5, 50], [6, 40]]) {
    const spec = { ...rule, min_colours, max_colour_percent };
    const few = ['mod', ['add', 'x', 'y'], 32 * (min_colours - 1)];
    for (const k of [40, 41, 42]) {
      const tree = ['mix', few, 32 * (min_colours - 1), prefix(k)];
      assert.equal(describe(raster(tree).pixels).counts[min_colours - 1], k);
      assert.equal(judge(tree, spec).ok, k >= 41);
    }
    const seven = ['add', 32, ['mod', ['add', 'x', 'y'], 224]];
    const last = Math.floor(area * max_colour_percent / 100);
    for (const k of [last - 1, last, last + 1]) {
      const tree = ['mix', seven, 0, prefix(k)];
      assert.equal(describe(raster(tree).pixels).largest_count, k);
      assert.equal(judge(tree, spec).ok, k <= last);
    }
  }
  for (const [axis, other, metric] of [['x', 'y', 'changes_y'], ['y', 'x', 'changes_x']]) {
    for (const k of [511, 512, 513]) {
      const tree = ['mix', axis, ['add', axis, 32], prefix(k, axis, other)];
      assert.equal(describe(raster(tree).pixels)[metric], k);
      assert.equal(judge(tree).ok, k >= 512);
    }
  }
});

test('exact palette relabelling preserves a seed composition, including wrapped reflections', () => {
  const labels = [4, 2, 7, 0, 6, 3, 1, 5];
  for (const id of seedIds) {
    const tree = JSON.parse(readFileSync(new URL('../panels/' + id + '.json', import.meta.url))).expression;
    const a = describe(raster(tree).pixels);
    const b = describe(a.pixels.map((_, i) =>
      labels[a.pixels[((i % n + 3) % n) * n + ((Math.floor(i / n) + 61) % n)]]));
    assert.equal(copy(a, b), true);
    assert.match(judge(tree, rule, [b]).errors[0] ?? '', /too close/);
    // End-to-end submission against actual seed pixels. Reversal is a bijection.
    const reverse = ['add', 255, ['mul', -256, ['mod', tree, 256]]];
    assert.match(judge(reverse, rule, seeds).errors[0] ?? '', /too close/);
  }
});

test('direct label mapping agrees for recolourings, equal histograms, and changed geometry', t => {
  let matches = 0;
  for (let k = 0; k < 60; k++) {
    const tree = ['mod', ['add', 'x', ['sin', ['mul', k * 29 + 127, 'y']]], 32 * (4 + k % 5)];
    const a = describe(raster(tree).pixels);
    const labels = [5, 3, 6, 1, 7, 2, 0, 4];
    const pixels = a.pixels.map((_, i) => {
      let x = i % n, y = Math.floor(i / n);
      if (k % 3 === 0 && y >= 32) x += 5;
      if (k % 2 === 0) [x, y] = [y, x];
      return labels[a.pixels[mod(y + k, n) * n + mod(x - 3 * k, n)]];
    });
    const b = describe(pixels);
    const expected = copy(a, b);
    matches += Number(expected);
    assert.equal(judge(tree, rule, [b]).ok, !expected, 'geometry ' + k);
  }
  assert.ok(matches > 0 && matches < 60);
  t.diagnostic(matches + ' copies and ' + (60 - matches) + ' distinct images');
});

test('the parser rejects both arity errors for every operation', () => {
  for (const [op, args] of Object.entries({
    sin: ['x'], abs: ['y'], add: ['x', 'y'], mul: ['x', 'y'], min: ['x', 'y'],
    max: ['x', 'y'], mod: ['x', 23], mix: ['x', 'y', 128],
  })) {
    for (const bad of [args.slice(0, -1), [...args, 1]]) assert.match(judge([op, ...bad]).errors[0], /expects/);
  }
});

test('the published coarse rule can reject two different weaves', () => {
  const first = ['mul', 1024, ['add', 'x', 'y']];
  const second = ['add', ['mul', 1024, 'x'], ['mul', 3072, 'y']];
  const a = judge(first), b = judge(second);
  assert.ok(a.ok && b.ok);
  assert.deepEqual(a.image.coarse, b.image.coarse);
  assert.notDeepEqual(a.image.pixels, b.image.pixels);
  assert.match(judge(second, rule, [a.image]).errors[0], /too close/);
});
