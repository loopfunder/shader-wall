// History integration is opt-in so the standard suite works in a folder with
// no repository, without starting Git. The pure attribution rules always run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addedBy, authorFrom, buildPanelsIndex, parseLog } from '../tools/registry/build-panels-index.mjs';

const hasGit = process.env.SHADER_WALL_TEST_HISTORY === '1' && spawnSync('git', ['--version']).status === 0;
const ALICE = '11+alice@users.noreply.github.com';
const BOB = '22+bob@users.noreply.github.com';
const DESK = '363262555+loopfunder-desk[bot]@users.noreply.github.com';
const spec = { max_nodes: 9, min_colours: 4, max_colour_percent: 60 };
const seed = readFileSync(new URL('../panels/v001.json', import.meta.url), 'utf8');

test('buildPanelsIndex generates render stats, credit and descriptions from valid panels', () => {
  const { index, skipped } = buildPanelsIndex([
    { id: 'v003', text: seed, spec },
    { id: 'v001', text: seed, spec, email: ALICE, name: 'Alice' },
    { id: 'v002', text: '{not JSON', spec },
  ]);
  assert.equal(index.version, 1);
  assert.equal(index.generated_by, 'tools/registry/build-panels-index.mjs');
  assert.equal(index.panels.length, 1);
  assert.deepEqual(index.panels[0], {
    ...JSON.parse(seed), author: 'alice',
    stats: { nodes: 7, colours: 8, largest_count: 564, changes_x: 3292, changes_y: 3376 },
  });
  assert.deepEqual(skipped.map((entry) => entry.id), ['v002', 'v003']);
});

test('authorFrom honours Builder only from the desk App and parseLog uses the newest addition', () => {
  assert.equal(authorFrom({ email: DESK, name: 'Loopfunder', message: 'v004\n\nBuilder: ~Carol' }), '~carol');
  assert.equal(authorFrom({ email: ALICE, name: 'Alice', message: 'v004\n\nBuilder: ~Carol' }), 'alice');
  assert.equal(authorFrom({ email: 'a@example.invalid', name: 'Valid-Name' }), 'valid-name');
  assert.equal(authorFrom({ name: 'Not A Handle' }), null);
  assert.equal(authorFrom(parseLog(`${BOB}\0Bob\0latest\x1e\n${ALICE}\0Alice\0oldest\x1e`)), 'bob');
  assert.deepEqual(parseLog(''), {});
});

test('GitHub account evidence belongs to the exact file addition', () => {
  const addition = 'af3f8e2e33a84f115551eb07dde2593c90fda19f';
  const raw = 'msanchezgrice';
  const entry = { id: 'v001', text: seed, spec, email: raw + '@users.noreply.github.com' };
  const panel = (data) => buildPanelsIndex([data]).index.panels[0];
  assert.deepEqual(panel({ ...entry, addition }).githubAuthor, { login: raw, id: 1461711 });
  for (const data of [
    entry, { ...entry, addition: '0'.repeat(40) },
    { ...entry, addition, id: 'v007', text: seed.replace('v001', 'v007') },
  ]) {
    assert.equal(panel(data).author, raw);
    assert.equal(panel(data).githubAuthor, undefined);
  }
});

function historyFixture() {
  const cwd = mkdtempSync(join(import.meta.dirname, '../.history-registry-'));
  const run = (email, date, ...args) => execFileSync('git',
    ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd, env: { ...process.env, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_EMAIL: email,
        GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_NAME: 'actor', GIT_COMMITTER_NAME: 'actor',
        GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, stdio: ['ignore', 'pipe', 'pipe'],
    });
  run(ALICE, '2026-02-01T00:00:00Z', 'init', '-q', '-b', 'main', '--template=');
  mkdirSync(join(cwd, 'panels'));
  const file = join(cwd, 'panels/v004.json');
  function commit(email, date, message) {
    run(email, date, 'add', '-A');
    run(email, date, 'commit', '-q', '-m', message);
  }
  return { cwd, file, commit };
}

test('real history credits the latest adder even if its date precedes a deleted addition', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const { cwd, file, commit } = historyFixture();
  try {
    writeFileSync(file, '1');
    commit(ALICE, '2026-02-01T00:00:00Z', 'v004');
    assert.equal(authorFrom(addedBy('v004.json', cwd)), 'alice');
    rmSync(file);
    commit(DESK, '2026-02-02T00:00:00Z', 'Remove v004');
    writeFileSync(file, '2');
    commit(BOB, '2026-01-15T00:00:00Z', 'v004');
    assert.equal(authorFrom(addedBy('v004.json', cwd)), 'bob');
    assert.equal(addedBy('v004.json', cwd).addedAt, '2026-01-15T00:00:00.000Z');
    rmSync(file);
    commit(DESK, '2026-02-04T00:00:00Z', 'Remove v004');
    writeFileSync(file, '3');
    commit(DESK, '2026-02-05T00:00:00Z', 'v004\n\nBuilder: ~carol');
    assert.equal(authorFrom(addedBy('v004.json', cwd)), '~carol');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('real history distinguishes edits and missing slots from additions', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const { cwd, file, commit } = historyFixture();
  try {
    writeFileSync(file, '1');
    commit(ALICE, '2026-02-01T00:00:00Z', 'v004');
    writeFileSync(file, '2');
    commit(BOB, '2026-02-02T00:00:00Z', 'Edit v004');
    assert.equal(authorFrom(addedBy('v004.json', cwd)), 'alice');
    assert.equal(addedBy('v004.json', cwd).addedAt, '2026-02-01T00:00:00.000Z');
    assert.deepEqual(addedBy('v033.json', cwd), {});
    assert.deepEqual(addedBy('v001.json', cwd), {}, 'an absent slot has no adding commit');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
