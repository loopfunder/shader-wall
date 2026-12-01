import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPanel } from '../tools/desk-check/panel.mjs';

const spec = { max_nodes: 64, min_colours: 4, max_colour_percent: 60 };
const text = (expression) => JSON.stringify({ id: 'v004', title: 'Test print', description: 'Generated sample.', expression });
const check = (expression, extra = {}) => checkPanel(text(expression), { expectedId: 'v004', spec, ...extra });

// Independent recursive BigInt evaluator: Euclidean division is performed as
// repeated correction of the signed remainder, and the sine table is derived
// here from the mathematical definition rather than imported from the interpreter.
const sine = Array.from({ length: 64 }, (_, i) => BigInt(Math.round(256 * Math.sin(Math.PI * i / 32))));
function residue(value, divisor) {
  const r = value % divisor;
  return r < 0n ? r + divisor : r;
}

function evaluate(expression, x, y) {
  if (expression === 'x') return x;
  if (expression === 'y') return y;
  if (typeof expression === 'number') return BigInt(expression);
  const [op, ...children] = expression;
  const [a, b, t] = children.map((child) => evaluate(child, x, y));
  let value;
  switch (op) {
    case 'add': value = a + b; break;
    case 'mul': value = a * b / 256n; break;
    case 'sin': value = sine[Number(residue(a, 256n) / 4n)]; break;
    case 'abs': value = a < 0n ? -a : a; break;
    case 'min': value = a < b ? a : b; break;
    case 'max': value = a > b ? a : b; break;
    case 'mix': {
      const weight = t < 0n ? 0n : t > 256n ? 256n : t;
      value = (a * (256n - weight) + b * weight) / 256n;
      break;
    }
    case 'mod': value = residue(a, b); break;
    default: throw new Error('bad oracle fixture');
  }
  if (value < -8192n) return -8192n;
  if (value > 8192n) return 8192n;
  return value;
}

function oracle(expression) {
  const pixels = [];
  for (let y = -252; y <= 252; y += 8) {
    const row = [];
    for (let x = -252; x <= 252; x += 8) {
      row.push(Number(residue(evaluate(expression, BigInt(x), BigInt(y)), 256n) / 32n));
    }
    pixels.push(row);
  }
  function worstColour(line) {
    return Math.max(...new Set(line).values().map((colour) => line.filter((p) => p === colour).length));
  }
  const flat = pixels.flat();
  const columns = pixels[0].map((_, x) => pixels.map((row) => row[x]));
  const colours = [...new Set(flat)].filter((colour) => flat.filter((p) => p === colour).length >= 41).length;
  const largest = worstColour(flat);
  const changes = (lines) => lines.reduce((n, line) => n + line.length - worstColour(line), 0);
  const x = changes(pixels);
  const y = changes(columns);
  return { flat, colours, largest, x, y, ok: colours >= 4 && largest <= 2457 && x >= 512 && y >= 512 };
}

function generate() {
  let state = 0x1a830b17;
  const pick = (array) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return array[Math.floor(state / 2 ** 32 * array.length)];
  };
  const leaves = ['x', 'y', -8192, 8192, -777, -257, -1, 0, 3, 49, 129, 256, 809];
  function tree(depth) {
    if (!depth || pick([false, false, false, true])) return pick(leaves);
    const op = pick(['add', 'mul', 'sin', 'abs', 'min', 'max', 'mix', 'mod']);
    const child = () => tree(depth - 1);
    switch (op) {
      case 'sin':
      case 'abs': return [op, child()];
      case 'mix': return [op, child(), child(), child()];
      case 'mod': return [op, child(), pick([1, 31, 32, 133, 255, 512, 8192])];
      default: return [op, child(), child()];
    }
  }
  const cases = new Map();
  while (cases.size < 480) {
    const subtree = tree(3);
    const expression = pick([subtree, ['add', subtree, 'x'], ['add', subtree, ['add', 'x', 'y']]]);
    cases.set(JSON.stringify(expression), expression);
  }
  return [...cases.values()];
}

test('480 distinct generated trees agree with recursive BigInt rendering and brute palette and axis tests', () => {
  let accepted = 0;
  for (const expression of generate()) {
    const slow = oracle(expression);
    const result = check(expression);
    assert.equal(result.ok, slow.ok, JSON.stringify(expression) + ': ' + result.errors.join(' '));
    if (result.ok) {
      accepted++;
      assert.deepEqual([...result.image.pixels], slow.flat);
      assert.deepEqual([result.stats.colours, result.stats.largest_count, result.stats.changes_x, result.stats.changes_y],
        [slow.colours, slow.largest, slow.x, slow.y]);
    }
  }
  assert.ok(accepted > 130 && accepted < 350, `exercise both outcomes, accepted ${accepted}`);
});

// Different image comparison. Explicitly rotate and mirror the grid, sort
// each square of pixels, and count the intersection of its colour multiset.
function oracleCopy(original, other) {
  function rotate(flat) {
    return flat.map((_, i) => flat[(63 - i % 64) * 64 + Math.floor(i / 64)]);
  }
  function mirror(flat) {
    return flat.map((_, i) => flat[Math.floor(i / 64) * 64 + 63 - i % 64]);
  }
  function matching(a, b) {
    let same = 0;
    for (let y = 0; y < 64; y += 8) {
      for (let x = 0; x < 64; x += 8) {
        const remaining = [];
        for (let row = y; row < y + 8; row++) remaining.push(...b.slice(row * 64 + x, row * 64 + x + 8));
        for (let row = y; row < y + 8; row++) {
          for (const colour of a.slice(row * 64 + x, row * 64 + x + 8)) {
            const match = remaining.indexOf(colour);
            if (match >= 0) { same++; remaining.splice(match, 1); }
          }
        }
      }
    }
    return same >= 4096 - 122;
  }
  const counts = (pixels) => Array.from({ length: 8 }, (_, c) => pixels.filter((p) => p === c).length).sort().join(',');
  function wrapped(a, b) {
    if (counts(a) !== counts(b)) return false;
    for (let dy = 0; dy < 64; dy++) {
      for (let dx = 0; dx < 64; dx++) {
        const labels = new Map();
        const used = new Set();
        if (b.every((colour, i) => {
          const source = a[((i >> 6) + dy) % 64 * 64 + ((i & 63) + dx) % 64];
          if (labels.has(source)) return labels.get(source) === colour;
          if (used.has(colour)) return false;
          labels.set(source, colour);
          used.add(colour);
          return true;
        })) return true;
      }
    }
    return false;
  }

  let image = original;
  for (let turn = 0; turn < 4; turn++) {
    for (const view of [image, mirror(image)]) {
      if (matching(view, other) || wrapped(view, other)) return true;
    }
    image = rotate(image);
  }
  return false;
}

test('coarse and wrapped copy judgement agrees with multiset matching and direct offset search', () => {
  const base = ['add', ['sin', 'x'], ['abs', 'y']];
  const prior = [{ name: 'v001.json', ...check(base).image }];
  const original = oracle(base).flat;
  const expressions = [
    ['add', ['abs', 'y'], ['sin', 'x']],
    ['add', ['sin', 'y'], ['abs', 'x']],
    ['add', ['sin', ['mul', -256, 'y']], ['abs', 'x']],
    ['add', ['sin', ['add', -248, 'x']], ['abs', ['add', -256, ['mod', ['add', 296, 'y'], 512]]]],
    ['add', base, 1],
    ['add', base, 5],
    ['add', base, 31],
    ['add', base, 32],
    ['add', 255, ['mul', -256, ['mod', base, 256]]],
    ['add', 96, ['add', ['sin', ['add', -56, 'x']], ['abs', 'y']]],
    ['add', ['sin', 'x'], ['sin', 'y']],
    ...Array.from({ length: 30 }, (_, i) => ['add', ['sin', ['add', 3 * i, 'y']], ['abs', 'x']]),
  ];
  let copies = 0;
  for (const expr of expressions) {
    const result = oracle(expr);
    assert.equal(result.ok, true, JSON.stringify(expr));
    const copy = oracleCopy(original, result.flat);
    copies += Number(copy);
    assert.equal(check(expr, { existing: prior }).ok, !copy, JSON.stringify(expr));
  }
  assert.ok(copies > 5 && copies < expressions.length - 5);
});
