// The entire panel language. It compiles a bounded data tree into a list of
// trusted arithmetic operations, then samples it on the same grid everywhere.
export const SIZE = 64;
const SCALE = 256;
export const LIMITS = Object.freeze({ maxBytes: 4096, maxNodes: 64, maxDepth: 16, maxValue: 8192 });
export const PALETTE = Object.freeze([
  '#101426', '#273265', '#3f6696', '#6eaaad', '#dce6c7', '#f1bf75', '#e87864', '#793f69',
]);
// sin(2πi/64) scaled by 256 and rounded to the nearest integer.
const SINE = Object.freeze([
  0, 25, 50, 74, 98, 121, 142, 162, 181, 198, 213, 226, 237, 245, 251, 255,
  256, 255, 251, 245, 237, 226, 213, 198, 181, 162, 142, 121, 98, 74, 50, 25,
  0, -25, -50, -74, -98, -121, -142, -162, -181, -198, -213, -226, -237, -245, -251, -255,
  -256, -255, -251, -245, -237, -226, -213, -198, -181, -162, -142, -121, -98, -74, -50, -25,
]);

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const wrap = (n, modulus) => ((n % modulus) + modulus) % modulus;
const ops = new Map([
  ['add', [2, (a, b) => a + b]],
  ['mul', [2, (a, b) => Math.trunc(a * b / SCALE)]],
  ['sin', [1, (a) => SINE[Math.floor(wrap(a, SCALE) / 4)]]],
  ['abs', [1, Math.abs]],
  ['min', [2, Math.min]],
  ['max', [2, Math.max]],
  ['mix', [3, (a, b, t) => Math.trunc((a * (SCALE - clamp(t, 0, SCALE)) + b * clamp(t, 0, SCALE)) / SCALE)]],
  ['mod', [2, wrap]],
]);

export function compile(expression, maxNodes = LIMITS.maxNodes) {
  if (!Number.isInteger(maxNodes) || maxNodes < 1 || maxNodes > LIMITS.maxNodes) {
    throw new Error('invalid node budget');
  }

  const program = [];
  let nodes = 0;
  function visit(node, path, depth) {
    if (++nodes > maxNodes || depth > LIMITS.maxDepth) {
      throw new Error(`too large to verify: use at most ${maxNodes} nodes and ${LIMITS.maxDepth} levels of expression nesting`);
    }

    if (node === 'x' || node === 'y') {
      program.push({ axis: node });
      return;
    }
    if (typeof node === 'number') {
      if (!Number.isInteger(node) || Math.abs(node) > LIMITS.maxValue) {
        throw new Error(`${path}: use a whole-number literal from -8192 to 8192`);
      }
      program.push({ value: node });
      return;
    }
    if (!Array.isArray(node)) throw new Error(`${path}: a node must be x, y, an integer or an operation array`);
    const [name] = node;
    const operation = ops.get(name);
    if (!operation) throw new Error(`${path}: unknown operation; see the operation table in docs/FORMAT.md`);
    const [arity, run] = operation;
    if (node.length !== arity + 1) throw new Error(`${path}: ${name} expects ${arity} operands`);
    if (name === 'mod' && (!Number.isInteger(node[2]) || node[2] <= 0 || node[2] > LIMITS.maxValue)) {
      throw new Error(`${path}: mod needs a positive integer literal from 1 to 8192 as its second operand`);
    }
    for (let i = 1; i <= arity; i++) visit(node[i], `${path}[${i}]`, depth + 1);
    program.push({ arity, run });
  }
  visit(expression, 'expression', 1);

  const stack = new Int32Array(nodes);
  function pixel(x, y) {
    let top = 0;
    for (const op of program) {
      if (op.run) {
        top -= op.arity;
        // Variadic min and max receive only their two declared inputs.
        const result = op.arity === 1 ? op.run(stack[top]) :
          op.arity === 2 ? op.run(stack[top], stack[top + 1]) :
            op.run(stack[top], stack[top + 1], stack[top + 2]);
        stack[top++] = clamp(result, -LIMITS.maxValue, LIMITS.maxValue);
      } else {
        stack[top++] = op.value ?? (op.axis === 'x' ? x : y);
      }
    }
    return Math.floor(wrap(stack[0], SCALE) / 32);
  }
  return { nodes, pixel };
}

export function render({ pixel }) {
  const pixels = new Uint8Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row++) {
    const y = 8 * row - 252;
    for (let col = 0; col < SIZE; col++) pixels[row * SIZE + col] = pixel(8 * col - 252, y);
  }
  return pixels;
}
