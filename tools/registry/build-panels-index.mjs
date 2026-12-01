#!/usr/bin/env node
// Writes the Pages index from trusted base slot data. Credit comes from the
// latest adding commit, or the desk App's Builder line on that commit.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeUtf8 } from '../desk-check/lib/common.mjs';
import { checkPanel, loadSpec, PANEL_IDS } from '../desk-check/panel.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NOREPLY_RE = /^(?:[0-9]+\+)?([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})@users\.noreply\.github\.com$/i;
const DESK_APP_RE = /^\d+\+loopfunder-desk\[bot\]@users\.noreply\.github\.com$/;
const BUILDER_LINE_RE = /^Builder: ~([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})$/;

export function handleFrom({ email, name }) {
  const m = NOREPLY_RE.exec(email ?? '');
  if (m) return m[1].toLowerCase();
  if (typeof name === 'string' && HANDLE_RE.test(name)) return name.toLowerCase();
  return null;
}

export function authorFrom({ email, name, message }) {
  if (DESK_APP_RE.test(email ?? '')) {
    for (const line of String(message ?? '').split(/\r?\n/)) {
      const m = BUILDER_LINE_RE.exec(line);
      if (m) return `~${m[1].toLowerCase()}`;
    }
  }
  return handleFrom({ email, name });
}

// git log output, one record per adding commit ("e-mail NUL name NUL message RS"), newest first
// (--topo-order: a commit is listed before its ancestors whatever its date says). The commit that
// added the file as it exists now is the first record.
export function parseLog(out) {
  const records = String(out).split('\x1e').map((r) => r.replace(/^\n/, '')).filter((r) => r.trim());
  const newest = records[0];
  if (!newest) return {};
  const [email, name, message] = newest.split('\0');
  return { email, name, message };
}

const seedIds = new Set(PANEL_IDS.slice(0, 3));

export function buildPanelsIndex(entries) {
  const panels = [];
  const skipped = [];
  for (const { id, text, spec, ...history } of [...entries].sort((a, b) => a.id.localeCompare(b.id))) {
    const result = checkPanel(text, { expectedId: id, spec });
    if (!result.ok) {
      skipped.push({ id, reason: result.errors[0] });
      continue;
    }
    const author = authorFrom(history) ?? 'unknown';
    panels.push({ ...result.panel, author, stats: result.stats });
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-panels-index.mjs', panels }, skipped };
}

export function addedBy(file, cwd = ROOT) {
  try {
    return parseLog(execFileSync('git', ['log', '--topo-order', '--diff-filter=A', '--format=%ae%x00%an%x00%B%x1e', '--', `panels/${file}`],
      { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch {
    return {};
  }
}

function main() {
  const dir = join(ROOT, 'panels');
  const specs = join(ROOT, 'desk', 'items');
  const noHistory = process.argv.includes('--no-history');
  const entries = [];
  for (const id of PANEL_IDS) {
    const file = `${id}.json`;
    const source = join(dir, file);
    if (!existsSync(source)) continue;
    const decoded = decodeUtf8(readFileSync(source));
    if (decoded.reason) throw new Error(`${file}: ${decoded.reason}`);
    const history = noHistory ? { name: seedIds.has(id) ? 'msanchezgrice' : undefined } : addedBy(file);
    entries.push({ id, text: decoded.text, spec: loadSpec(specs, id), ...history });
  }
  const { index, skipped } = buildPanelsIndex(entries);
  if (skipped.length) {
    for (const entry of skipped) console.error(`${entry.id}: ${entry.reason}`);
    process.exitCode = 1;
    return;
  }
  const output = `${JSON.stringify(index, null, 2)}\n`;
  const target = join(dir, 'index.json');
  if (process.argv.includes('--check')) {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== output) {
      console.error('panels/index.json is out of date');
      process.exitCode = 1;
    }
    return;
  }
  writeFileSync(target, output);
  console.log(`panels/index.json: ${index.panels.length} panels`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
