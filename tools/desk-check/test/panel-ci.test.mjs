// Exercise the panel and final workflow entry points from gate output without
// invoking Git. The unchanged gate decision has its own malicious-PR tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname;
const panel = { ...JSON.parse(readFileSync(join(root, 'docs/examples/starter-pass.json'))), id: 'v004' };
const valid = JSON.stringify(panel);

function fixture(t) {
  const scratch = mkdtempSync(join(root, '.panel-test-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const existing = join(scratch, 'existing');
  const specs = join(scratch, 'specs');
  mkdirSync(existing);
  mkdirSync(specs);
  writeFileSync(join(scratch, 'legacy.json'), '{}');
  const gate = { kind: 'add', item_id: 'v004', path: 'panels/v004.json', file: 'submission.json' };
  const gatePath = join(scratch, 'gate.json');
  const file = join(scratch, 'submission.json');
  const verdict = join(scratch, 'verdict.json');
  writeFileSync(gatePath, JSON.stringify(gate));
  writeFileSync(file, valid);
  const baseSpec = readFileSync(join(root, 'desk/items/v004.json'), 'utf8');
  const specPath = join(specs, 'v004.json');
  writeFileSync(specPath, baseSpec);
  const node = (script, args) => spawnSync(process.execPath, [join(root, 'tools/desk-check', script), ...args],
    { encoding: 'utf8', timeout: 15000, env: {} });
  const run = (extra = ['--existing', existing, '--specs', specs]) =>
    node('panel.mjs', ['--gate', gatePath, '--out', scratch, ...extra]);
  const final = () => node('final.mjs', ['--out', scratch, '--stage', 'panel']);
  function reject(pattern, extra) {
    const result = run(extra);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, pattern);
    assert.equal(JSON.parse(readFileSync(verdict)).accepted, false);
    assert.equal(final().status, 1);
  }
  return { file, run, final, reject, baseSpec, specPath, existing, specs, gate, gatePath };
}

test('the panel step emits an accepted verdict and final reads it only for the panel stage', (t) => {
  const ctx = fixture(t);
  assert.equal(ctx.final().status, 1, 'no verdict cannot pass');
  const result = ctx.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^ACCEPTED: v004 \(9 nodes, 8 colours,/);
  assert.equal(ctx.final().stdout.trim(), 'ACCEPTED: v004');
});

test('the gate may authorize a removal with no submission or spec', (t) => {
  const { gate, gatePath, file, specPath, run, final } = fixture(t);
  rmSync(file);
  rmSync(specPath);
  writeFileSync(gatePath, JSON.stringify({ ...gate, kind: 'remove', file: undefined }));
  assert.match(run([]).stdout, /^ACCEPTED: removal of panels\/v004\.json by the desk/);
  assert.equal(final().status, 0);
});

test('the CLI rejects invalid encodings, oversized bytes, and nonregular input', (t) => {
  const { file, reject } = fixture(t);
  for (const [data, error] of [
    [Buffer.from([0xff, 0xfe]), /not valid UTF-8/],
    ['\uFEFF' + valid, /byte order mark/],
    ['\0', /NUL/],
    [valid.padEnd(4097), /too large to verify/],
    ['{}', /exact fields/],
  ]) {
    writeFileSync(file, data);
    reject(error);
  }
  rmSync(file);
  mkdirSync(file);
  reject(/regular file/);
  rmSync(file, { recursive: true });
  symlinkSync('gate.json', file);
  reject(/ELOOP/);
});

test('the base spec cannot be missing, spoofed, omitted or enlarged from the submission', (t) => {
  const { specPath, baseSpec, file, reject } = fixture(t);
  reject(/base --existing and --specs/, []);
  rmSync(specPath);
  reject(/spec file is missing/);
  writeFileSync(specPath, '{}');
  reject(/item id and slot_path/);
  const item = JSON.parse(baseSpec);
  item.spec.max_nodes = 2;
  writeFileSync(specPath, JSON.stringify(item));
  reject(/too large to verify.*2 nodes/);
  writeFileSync(file, JSON.stringify({ ...panel, spec: { max_nodes: 9999 } }));
  reject(/exact fields/);
  writeFileSync(specPath, baseSpec.replace('"max_nodes": 9', '"max_nodes": 9, "max_nodes": 64'));
  reject(/duplicate key/);
});

test('missing or malformed base archive fails closed and a same-slot copy in CI remains a copy', (t) => {
  const { existing, reject } = fixture(t);
  rmSync(existing, { recursive: true });
  reject(/ENOENT/);
  mkdirSync(existing);
  const other = join(existing, 'v001.json');
  writeFileSync(other, '{}');
  reject(/invalid base panel v001/);
  rmSync(other);
  writeFileSync(join(existing, 'v004.json'), valid);
  reject(/too close to panels\/v004\.json/);
});

test('gate metadata may name only a matching slot and the fixed extracted filename', (t) => {
  const { gate, gatePath, reject } = fixture(t);
  for (const [changes, reason] of [
    [{ kind: 'unknown' }, /unknown kind/],
    [{ item_id: '../v004' }, /matching slot/],
    [{ path: 'panels/v005.json' }, /matching slot/],
    [{ file: '../v004.json' }, /submission\.json/],
  ]) {
    writeFileSync(gatePath, JSON.stringify({ ...gate, ...changes }));
    reject(reason);
  }
});

test('every occupied base slot meets its own spec and rendered quality floor', t => {
  const { existing, specs, reject, run } = fixture(t);
  const archived = { ...panel, id: 'v001', expression: ['add', ['abs', ['add', 'x', 'y']], ['sin', 'x']] };
  const path = join(existing, 'v001.json');
  const item = JSON.parse(readFileSync(join(root, 'desk/items/v001.json')));
  const specPath = join(specs, 'v001.json');
  writeFileSync(path, JSON.stringify(archived));
  reject(/invalid base panel v001.*spec file is missing/);
  writeFileSync(specPath, JSON.stringify(item));
  assert.equal(run().status, 0);
  writeFileSync(specPath, JSON.stringify({ ...item, spec: { ...item.spec, max_nodes: 4 } }));
  reject(/invalid base panel v001.*at most 4 nodes/);
  writeFileSync(specPath, JSON.stringify(item));
  writeFileSync(path, JSON.stringify({ ...archived, expression: 'y' }));
  reject(/invalid base panel v001.*vary along x/);
});


test('sparse oversized input, deep containers and truncated UTF-8 return ordinary CLI verdicts', t => {
  const { file, reject } = fixture(t);
  truncateSync(file, 64 * 1024 * 1024);
  reject(/too large to verify/);
  writeFileSync(file, '['.repeat(2048) + ']'.repeat(2048));
  reject(/nesting/);
  for (const bytes of [[0xc2], [0xe2, 0x82], [0xf0, 0x9f, 0x92], [0xc0, 0x80], [0xed, 0xa0, 0x80]]) {
    writeFileSync(file, Buffer.from(bytes));
    reject(/UTF-8/);
  }
});

test('only identical historical archive bytes get their old floor, and new submissions always face the current floor', async t => {
  const { createHash } = await import('node:crypto');
  const { checkFromBase } = await import('../panel.mjs');
  const { existing, specs } = fixture(t);
  const text = JSON.stringify({ ...panel, expression: ['add', 'x', 'y'] });
  const digest = createHash('sha256').update(text).digest('hex');
  const args = { existing, specs, itemId: 'v004', skipId: 'v004', text };
  writeFileSync(join(specs, '..', 'legacy.json'), JSON.stringify({ v004: digest }));
  assert.equal(checkFromBase({ ...args, published: true }).ok, true);
  assert.match(checkFromBase(args).errors[0], /patch shapes/);
  assert.match(checkFromBase({ ...args, published: true, text: text + '\n' }).errors[0], /patch shapes/);
  const archived = text.replace('v004', 'v001');
  writeFileSync(join(existing, 'v001.json'), archived);
  writeFileSync(join(specs, 'v001.json'), readFileSync(join(root, 'desk/items/v001.json')));
  const record = join(specs, '..', 'legacy.json');
  writeFileSync(record, JSON.stringify({ v001: createHash('sha256').update(archived).digest('hex') }));
  assert.equal(checkFromBase({ ...args, text: valid }).ok, true);
  writeFileSync(join(existing, 'v001.json'), archived + '\n');
  assert.match(checkFromBase({ ...args, text: valid }).errors[0], /invalid base panel v001.*patch shapes/);
  rmSync(record);
  assert.equal(checkFromBase({ ...args, text: valid }).ok, false);
});
