// End-to-end gate runs against real git repositories built in a temp folder,
// the way CI uses it: a merge commit whose first parent is base, a name-status
// listing written to a file, and the gate CLI reading the repository as data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'gate.mjs');
const PANEL = join(dirname(fileURLToPath(import.meta.url)), '..', 'panel.mjs');
const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'final.mjs');

const hasGit = process.env.SHADER_WALL_TEST_HISTORY === '1' && spawnSync('git', ['--version']).status === 0;

const project = {
  slug: 'test-project',
  check_name: 'desk-check',
  slots: [{ pattern: '^panels/(?<item>v[0-9]{3})\\.json$', item_id: '{item}', max_bytes: 4096 }],
  protected: ['tools/**', '.github/**', 'desk/**', 'package.json'],
};

const BASE_PANEL = {
  id: 'v001', title: 'Base panel', description: 'Crossing curves.',
  expression: ['add', ['abs', ['add', 'x', 'y']], ['sin', 'x']],
};
const GOOD_PANEL = {
  id: 'v002', title: 'Test panel', description: 'Diagonal bands.',
  expression: ['add', ['sin', ['mul', 120, 'x']], ['abs', ['add', 'x', 'y']]],
};
const V001_ITEM = { item_id: 'v001', slot_path: 'panels/v001.json', spec: { max_nodes: 9, min_colours: 4, max_colour_percent: 60, min_patch_shapes: 12, min_junction_blocks: 8, min_quiet_quads: 256, min_distance: 164 } };
const V002_ITEM = {
  item_id: 'v002', slot_path: 'panels/v002.json',
  spec: { max_nodes: 9, min_colours: 4, max_colour_percent: 60, min_patch_shapes: 12, min_junction_blocks: 8, min_quiet_quads: 256, min_distance: 164 },
};

function makeRepo(prChange, proj = project) {
  const root = mkdtempSync(join(tmpdir(), 'desk-gate-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const env = {
    ...process.env,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  git('init', '-q', '-b', 'main', '--template=');
  mkdirSync(join(repo, 'panels'));
  writeFileSync(join(repo, 'panels', 'v001.json'), JSON.stringify(BASE_PANEL));
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'pr');
  prChange(repo, git);
  git('add', '-A');
  git('commit', '-q', '-m', 'pr');
  git('checkout', '-q', '--detach', 'main');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'pr');
  const scratch = join(root, 'scratch');
  mkdirSync(scratch);
  writeFileSync(join(scratch, 'name-status.z'), execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', 'HEAD^1', 'HEAD'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  writeFileSync(join(root, 'project.json'), JSON.stringify(proj));
  return { root, repo, scratch };
}

function runGate({ root, repo, scratch }, title, facts = {}) {
  const r = spawnSync(process.execPath, [GATE, '--repo', join(repo, '.git'), '--name-status', join(scratch, 'name-status.z'), '--project', join(root, 'project.json'), '--out', scratch], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir(), HOME: root, ...(title === undefined ? {} : { PR_TITLE: title }), ...facts },
    encoding: 'utf8',
  });
  return r;
}

// The two steps after the gate, as the workflow runs them: the panel step only
// when the gate passed, the verdict step always.
function runRest({ root, scratch }, gateStatus, { existing, specs } = {}) {
  const opts = { env: { PATH: process.env.PATH }, encoding: 'utf8' };
  const basePanels = join(root, 'base-panels');
  const baseSpecs = join(root, 'base-specs');
  writeFileSync(join(root, 'legacy.json'), '{}');
  mkdirSync(basePanels, { recursive: true });
  mkdirSync(baseSpecs, { recursive: true });
  for (const [name, text] of Object.entries(existing ?? { 'v001.json': JSON.stringify(BASE_PANEL) })) {
    writeFileSync(join(basePanels, name), text);
  }
  for (const [name, text] of Object.entries(specs ?? { 'v001.json': JSON.stringify(V001_ITEM), 'v002.json': JSON.stringify(V002_ITEM) })) {
    writeFileSync(join(baseSpecs, name), text);
  }
  const panel =
    gateStatus === 0
      ? spawnSync(process.execPath, [PANEL, '--gate', join(scratch, 'gate.json'), '--existing', basePanels, '--specs', baseSpecs, '--out', scratch], opts)
      : null;
  const final = spawnSync(process.execPath, [FINAL, '--out', scratch, '--stage', 'panel'], opts);
  return { panel, final };
}

test('real git: a single added panel passes gate and is extracted as data', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'panels', 'v002.json'), '{"id":"v002"}'));
  try {
    const r = runGate(ctx, 'v002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: panels\/v002\.json -> v002/m);
    assert.equal(readFileSync(join(ctx.scratch, 'submission.json'), 'utf8'), '{"id":"v002"}');
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.item_id, 'v002');
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a symlink in the slot is rejected', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const ctx = makeRepo((repo) => symlinkSync('/etc/passwd', join(repo, 'panels', 'v002.json')));
  try {
    const r = runGate(ctx, 'v002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*regular file/m);
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.equal(v.accepted, false);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: modifying an existing panel is rejected', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'panels', 'v001.json'), '{"id":"v001","x":1}'));
  try {
    const r = runGate(ctx, 'v001');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*must be added/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a file name with a command substitution is rejected and nothing runs', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'panels', '$(touch PWNED).json'), '{}'));
  try {
    const r = runGate(ctx, 'v002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*path/m);
    assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
    assert.equal(existsSync(join(ctx.scratch, 'PWNED')), false);
    assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: two files are rejected', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const ctx = makeRepo((repo) => {
    writeFileSync(join(repo, 'panels', 'v002.json'), '{}');
    writeFileSync(join(repo, 'package.json'), '{}');
  });
  try {
    const r = runGate(ctx, 'v002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*exactly one file/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('gate CLI fails closed when the title is missing', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'panels', 'v002.json'), '{}'));
  try {
    const r = runGate(ctx, undefined);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: /m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

// Removals by the desk.
const DESK_BOT_ID = '363262555';
const withBot = { ...project, desk_bot_id: Number(DESK_BOT_ID) };
const deskEnv = () => ({ PR_AUTHOR_ID: DESK_BOT_ID, PR_HEAD_REPO: 'loopfunder/shader-wall', PR_BASE_REPO: 'loopfunder/shader-wall', PR_HEAD_REF: 'desk/remove-v001-0a1b2c3d' });
const removeK001 = (repo) => rmSync(join(repo, 'panels', 'v001.json'));

test('real git: a removal by the desk is accepted end to end (gate, panel step, verdict)', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const ctx = makeRepo(removeK001, withBot);
  try {
    const r = runGate(ctx, 'remove v001', deskEnv());
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: removal of panels\/v001\.json -> v001$/m);
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.kind, 'remove');
    assert.equal(gate.path, 'panels/v001.json');
    assert.equal(gate.item_id, 'v001');
    assert.equal(gate.file, undefined, 'nothing is extracted for a removal');
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const { panel, final } = runRest(ctx, r.status);
    assert.equal(panel.status, 0, panel.stdout + panel.stderr);
    assert.match(panel.stdout, /^ACCEPTED: removal of panels\/v001\.json by the desk$/m);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.deepEqual([v.stage, v.accepted, v.kind], ['panel', true, 'remove']);
    assert.equal(final.status, 0, final.stdout + final.stderr);
    assert.match(final.stdout, /^ACCEPTED: v001$/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a removal fails the check when any one condition fails', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const cases = [
    ['wrong author id', withBot, { PR_AUTHOR_ID: '1' }, /author/],
    ['missing desk_bot_id', project, {}, /desk_bot_id/],
    ['a fork as head', withBot, { PR_HEAD_REPO: 'mallory/shader-wall' }, /head repository/],
    ['a branch not starting with desk/remove-', withBot, { PR_HEAD_REF: 'remove-v001' }, /branch/],
    ['facts missing from env', withBot, { PR_AUTHOR_ID: undefined, PR_HEAD_REPO: undefined, PR_BASE_REPO: undefined, PR_HEAD_REF: undefined }, /author/],
    ['a malformed author id', withBot, { PR_AUTHOR_ID: `${DESK_BOT_ID}\n::error::forged` }, /author/],
    ['a malformed branch', withBot, { PR_HEAD_REF: 'desk/remove-$(touch PWNED)' }, /branch/],
  ];
  for (const [name, proj, override, reason] of cases) {
    const ctx = makeRepo(removeK001, proj);
    try {
      const env = { ...deskEnv(), ...override };
      for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
      const r = runGate(ctx, 'v001', env);
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1, name);
      assert.ok(!/^::/m.test(r.stdout), `${name}: no workflow command can be started from the output`);
      assert.equal(existsSync(join(ctx.scratch, 'gate.json')), false, name);
      assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
      assert.match(final.stdout, /^REJECTED: /m);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: two deleted files, a deleted non-slot file, and a delete plus an add are rejected', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const cases = [
    ['two deleted files', (repo) => (writeFileSync(join(repo, 'panels', 'v002.json'), '{}'), null), (repo) => (rmSync(join(repo, 'panels', 'v001.json')), rmSync(join(repo, 'panels', 'v002.json'))), /exactly one file/],
    ['a deleted file outside a slot', (repo) => writeFileSync(join(repo, 'NOTES.md'), 'x'), (repo) => rmSync(join(repo, 'NOTES.md')), /not a slot/],
    ['a delete plus an add', null, (repo) => (rmSync(join(repo, 'panels', 'v001.json')), writeFileSync(join(repo, 'panels', 'v002.json'), '{}')), /exactly one file/],
  ];
  for (const [name, extraBase, change, reason] of cases) {
    const ctx = makeRepo((repo, git) => {
      if (extraBase) {
        extraBase(repo);
        git('add', '-A');
        git('commit', '-q', '-m', 'more base');
        git('checkout', '-q', 'main');
        git('merge', '-q', '--ff-only', 'pr');
        git('checkout', '-q', 'pr');
      }
      change(repo);
    }, withBot);
    try {
      const r = runGate(ctx, 'v001', deskEnv());
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: an ordinary added panel passes end to end (gate, panel check, final)', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const text = JSON.stringify(GOOD_PANEL);
  for (const facts of [{}, deskEnv(), { PR_AUTHOR_ID: 'junk', PR_HEAD_REPO: 'mallory/fork', PR_BASE_REPO: '', PR_HEAD_REF: 'main' }]) {
    const ctx = makeRepo((repo) => writeFileSync(join(repo, 'panels', 'v002.json'), text), withBot);
    try {
      const r = runGate(ctx, 'v002', facts);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^GATE OK: panels\/v002\.json -> v002/m);
      assert.equal(JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8')).kind, 'add');
      const rest = runRest(ctx, r.status);
      assert.equal(rest.panel.status, 0, rest.panel.stdout + rest.panel.stderr);
      assert.match(rest.panel.stdout, /^ACCEPTED: v002 \(9 nodes, 8 colours, largest 589\/4096 pixels, x\/y variation 3033\/3381 pixels\)$/m);
      assert.equal(rest.final.status, 0, rest.final.stdout + rest.final.stderr);
      assert.match(rest.final.stdout, /^ACCEPTED: v002$/m);
      // and the title rule still applies
      const bad = runGate(ctx, 'v003', facts);
      assert.notEqual(bad.status, 0);
      assert.match(bad.stdout, /title/);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: a mirrored copy of a merged panel passes the gate but fails the check', { skip: !hasGit && 'requires npm run test:history with Git installed' }, () => {
  const original = {
    id: 'v001',
    title: 'Original panel', description: 'Diagonal bands.',
    expression: GOOD_PANEL.expression,
  };
  const copy = {
    id: 'v002',
    title: 'My totally new panel', description: 'Diagonal bands.',
    expression: ['add', ['sin', ['mul', 120, 'y']], ['abs', ['add', 'y', 'x']]],
  };
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'panels', 'v002.json'), JSON.stringify(copy)));
  try {
    const r = runGate(ctx, 'v002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { panel, final } = runRest(ctx, r.status, { existing: { 'v001.json': JSON.stringify(original) } });
    assert.notEqual(panel.status, 0, panel.stdout);
    assert.match(panel.stdout, /^REJECTED: .*panels\/v001\.json/m);
    assert.notEqual(final.status, 0);
    assert.match(final.stdout, /^REJECTED: .*panels\/v001\.json/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('the panel step refuses a gate.json of an unknown kind', () => {
  const root = mkdtempSync(join(tmpdir(), 'desk-panel-'));
  try {
    for (const gate of [{ kind: 'weird', item_id: 'v001' }, { kind: 'remove', item_id: 'v001' }, { kind: 'remove', path: 'panels/v001.json' }]) {
      writeFileSync(join(root, 'gate.json'), JSON.stringify(gate));
      const r = spawnSync(process.execPath, [PANEL, '--gate', join(root, 'gate.json'), '--out', root], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
      assert.notEqual(r.status, 0, JSON.stringify(gate));
      assert.match(r.stdout, /^REJECTED: /m);
      assert.equal(JSON.parse(readFileSync(join(root, 'verdict.json'), 'utf8')).accepted, false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
