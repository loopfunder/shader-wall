import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const ready = existsSync(new URL('../panel.mjs', import.meta.url));
const rule = { max_nodes: 64, min_colours: 4, max_colour_percent: 60 };
const expression = ['add', 'x', 'y'];
const panel = { id: 'v004', title: 'Test print', description: 'Diagonal bands.', expression };

test('accepts a valid two-axis print and reports the actual raster statistics', async () => {
  assert.ok(ready, 'the panel judgement is implemented');
  const { checkPanel } = await import('../panel.mjs');
  const result = checkPanel(JSON.stringify(panel), { expectedId: 'v004', spec: rule });
  assert.equal(result.ok, true, result.errors.join(' '));
  assert.equal(result.stats.nodes, 3);
  assert.equal(result.stats.colours, 8);
  assert.equal(result.stats.largest_count, 512);
});

test('rejects malformed files and structural or arithmetic budget violations', async () => {
  assert.ok(ready, 'the panel judgement is implemented');
  const { checkPanel } = await import('../panel.mjs');
  const text = JSON.stringify(panel);
  const check = (candidate, spec = rule) => checkPanel(candidate, { expectedId: 'v004', spec }).errors[0];
  const override = (changes) => JSON.stringify({ ...panel, ...changes });
  const balanced = (depth) => depth === 0 ? 0 : ['add', balanced(depth - 1), balanced(depth - 1)];
  const cases = [
    [' '.repeat(4097), /4,096 bytes/],
    ['', /JSON/],
    [text + '{}', /trailing/],
    [text.replace('"id":', '"id":"v004","\\u0069d":'), /duplicate key/],
    [text.replace('"id":', '"__proto__":{},"id":'), /forbidden key/],
    ['[]', /object/],
    [override({ palette: [] }), /exact fields/],
    [override({ description: undefined }), /exact fields/],
    [override({ id: 'v034' }), /v001 to v033/],
    [override({ id: 'v005' }), /must equal/],
    [override({ title: ' ' }), /title/],
    [override({ title: 'A'.repeat(61) }), /title/],
    [override({ description: 'A'.repeat(161) }), /description/],
    [override({ description: 4 }), /description/],
    [override({ description: '<script>run</script>' }), /description/],
    [override({ title: 'Read https://example.test' }), /title/],
    [override({ title: 'Invisible\u202ereorder' }), /title/],
    [override({ title: 'Invisible\uFE0Fselector' }), /title/],
    [override({ title: '\ud800' }), /title/],
    [override({ expression: 'time' }), /node/],
    [override({ expression: { op: 'x' } }), /node/],
    [override({ expression: ['constructor', 'x'] }), /operation/],
    [override({ expression: ['add', 'x'] }), /expects 2/],
    [override({ expression: ['mix', 'x', 'y', 0, 1] }), /expects 3/],
    [override({ expression: ['mod', 'x', 0] }), /positive integer literal/],
    [override({ expression: ['mod', 'x', ['abs', 256]] }), /positive integer literal/],
    [override({ expression: ['mod', 'x', -256] }), /positive integer literal/],
    [override({ expression: 8193 }), /8192/],
    [override({ expression: -8193 }), /8192/],
    [text.replace('"x"', '1.00000000000000000000001'), /whole-number/],
    [text.replace('"x"', '1e-9999'), /whole-number/],
    [override({ expression: Array.from({length: 17}).reduce((node) => ['abs', node], 'x') }), /too large to verify.*nesting/],
    [override({ expression: balanced(6) }), /too large to verify.*nodes/],
  ];
  for (const [input, message] of cases) assert.match(check(input) ?? '', message, input.slice(0, 120));
  assert.match(check(text, { ...rule, max_nodes: 2 }), /too large to verify.*2 nodes/);
  for (const spec of [null, { ...rule, fake: 0 }, { ...rule, max_nodes: 65 },
    { ...rule, min_colours: 3 }, { ...rule, max_colour_percent: 61 }]) {
    assert.match(check(text, spec), /item spec/);
  }
});

test('rejects scarcity, excessive dominance and one-axis or almost one-axis output', async () => {
  assert.ok(ready, 'the panel judgement is implemented');
  const { checkPanel } = await import('../panel.mjs');
  const check = (expression) => checkPanel(JSON.stringify({ ...panel, expression }),
    { expectedId: panel.id, spec: rule }).errors[0];

  assert.match(check(0), /at least 4 palette colours/);
  assert.match(check(['max', 150, ['min', 255, ['add', 'x', 'y']]]), /largest colour/);
  assert.match(check('x'), /vary along y/);
  assert.match(check('y'), /vary along x/);
  assert.match(check(['add', 'x', ['max', 230, 'y']]), /vary along y/);
});

test('detects rendered copies after reassociation, mirroring, rotation and wrapped shifts', async () => {
  assert.ok(ready, 'the panel judgement is implemented');
  const { checkPanel } = await import('../panel.mjs');
  const first = ['add', ['sin', 'x'], ['abs', 'y']];
  const text = (expression) => JSON.stringify({ ...panel, expression });
  const run = (tree, existing) => checkPanel(text(tree), { expectedId: panel.id, spec: rule, existing });
  const original = run(first);
  assert.equal(original.ok, true, original.errors.join(' '));
  const existing = [{ name: 'v001.json', ...original.image }];
  const copies = [
    ['add', ['abs', 'y'], ['sin', 'x']],
    ['add', ['sin', ['mul', -256, 'x']], ['abs', 'y']],
    ['add', ['sin', 'y'], ['abs', 'x']],
    ['add', ['sin', ['add', 24, 'x']], ['abs', ['add', -256, ['mod', ['add', 296, 'y'], 512]]]],
    ['add', ['add', ['sin', 'x'], ['abs', 'y']], 1],
    ['add', 32, first],
    ['add', 96, ['add', ['sin', ['add', -56, 'x']], ['abs', 'y']]],
  ];
  for (const copy of copies) assert.match(run(copy, existing).errors[0], /too close to panels\/v001\.json/);
  assert.equal(run(['add', ['sin', 'x'], ['sin', 'y']], existing).ok, true);
});

test('an exact 512-pixel second-axis change passes and 448 pixels fail', async () => {
  const { checkPanel } = await import('../panel.mjs');
  const run = (edge) => checkPanel(JSON.stringify({
    ...panel,
    expression: ['add', 'x', ['min', 32, ['max', 0, ['mul', 1024, ['add', 'y', edge]]]]],
  }), { expectedId: panel.id, spec: rule });
  assert.match(run(-196).errors[0], /vary along y/);
  const exact = run(-188);
  assert.equal(exact.ok, true, exact.errors.join(' '));
  assert.equal(exact.stats.changes_y, 512);
});

test('a largest-file acceptance cannot be extended by one byte or one node', async () => {
  const { checkPanel } = await import('../panel.mjs');
  const zeros = (depth) => depth === 0 ? 0 : ['add', zeros(depth - 1), zeros(depth - 1)];
  const full = ['add', ['add', expression, zeros(4)], ['add', zeros(3), ['add', zeros(2), ['mix', 0, 0, 0]]]];
  const text = JSON.stringify({ ...panel, expression: full }).padEnd(4096);
  const check = (input, existing) => checkPanel(input, { expectedId: panel.id, spec: rule, existing });
  assert.equal(check(text).stats?.nodes, 64);
  assert.match(check(text + ' ').errors[0], /4,096 bytes/);
  assert.match(check(JSON.stringify({ ...panel, expression: ['abs', full] })).errors[0], /64 nodes/);
  assert.match(check(text, new Array(34)).errors[0], /base gallery exceeds/);
});
