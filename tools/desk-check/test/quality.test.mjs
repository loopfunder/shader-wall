import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPanel } from '../panel.mjs';

const root = new URL('../../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
for (const tier of ['starter', 'standard', 'showcase']) {
  for (const kind of ['pass', 'reject']) {
    test(`${tier} ${kind} witness meets its recorded verdict`, () => {
      const text = read(`docs/examples/${tier}-${kind}.json`);
      const { id } = JSON.parse(text);
      const { spec } = JSON.parse(read(`desk/items/${id}.json`));
      const result = checkPanel(text, { spec, expectedId: id });
      assert.equal(result.ok, kind === 'pass', result.errors.join(' '));
      if (kind === 'reject') assert.match(result.errors[0], /patch shapes|junction blocks/);
    });
  }
}

test('the coarse floor catches a one-unit frequency edit beyond the historical distance', () => {
  const panel = JSON.parse(read('docs/examples/starter-pass.json'));
  const { spec } = JSON.parse(read(`desk/items/${panel.id}.json`));
  const judge = (existing = []) => checkPanel(JSON.stringify(panel), { spec, expectedId: panel.id, existing });
  const other = { ...judge().image, name: 'v033.json' };
  panel.expression[1][1][1] = 121;
  assert.match(judge([other]).errors[0], /124 discrepant.*at least 164/);
  panel.expression[1][1][1] = 118;
  assert.equal(judge([other]).ok, true, '164 assignments is the inclusive starter boundary');
  assert.match(judge([{ ...other, min_distance: 246 }]).errors[0], /164 discrepant.*at least 246/);
});

test('a dead branch cannot supply visible structure and a dense pattern needs quiet regions', () => {
  const panel = JSON.parse(read('docs/examples/showcase-pass.json'));
  const { spec } = JSON.parse(read(`desk/items/${panel.id}.json`));
  const judge = expression => checkPanel(JSON.stringify({ ...panel, expression }), { spec, expectedId: panel.id });
  assert.match(judge(['mix', ['add', 'x', 'y'], panel.expression, 0]).errors[0], /1 patch shape/);
  assert.match(checkPanel(JSON.stringify(panel), { expectedId: panel.id, spec: { ...spec, min_quiet_quads: 2411 } }).errors[0],
    /2410 quiet quads.*2411/);
});

test('the worked format example and a small phase edit are reserved', () => {
  const panel = JSON.parse(read('docs/examples/standard-pass.json'));
  const { spec } = JSON.parse(read(`desk/items/${panel.id}.json`));
  const example = ['add', ['sin', ['mul', 144, 'x']], ['sin', ['mul', 379, 'y']]];
  for (const expression of [example, ['add', example, 1]]) {
    const result = checkPanel(JSON.stringify({ ...panel, expression }), { spec, expectedId: panel.id });
    assert.match(result.errors[0], /too close to the format example/);
  }
});
