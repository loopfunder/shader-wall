#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { makeThumbs } from '../make-thumbs.mjs';
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Writes the Pages index from trusted base slot data. Credit comes from the
// latest adding commit, or the desk App's Builder line on that commit.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeUtf8 } from '../desk-check/lib/common.mjs';
import { archiveSpec, checkPanel, loadExistingImages, loadLegacy, loadSpec, PANEL_IDS } from '../desk-check/panel.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

// From the GitHub commit response's top-level author and added file list.
const verifiedAdditions = [
  { addition: 'af3f8e2e33a84f115551eb07dde2593c90fda19f', slots: ['v001', 'v002', 'v003'],
    githubAuthor: { login: 'msanchezgrice', id: 1461711 } },
];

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
    const evidence = verifiedAdditions.find(row => row.addition === history.addition && row.slots.includes(id));
    const panel = { ...result.panel, author, stats: result.stats };
    if (history.early) panel.early = true;
    if (history.addedAt) panel.addedAt = history.addedAt;
    if (evidence) panel.githubAuthor = evidence.githubAuthor;
    panels.push(panel);
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-panels-index.mjs', panels }, skipped };
}

// Compare prints within their own era. The current slot floor provides a
// categorical quality signal. Extra nodes and extra colours earn no bonus.
export function rankCatalogue(panels, belowFloor) {
  const tiers = { showcase: 3, standard: 2, starter: 1 };
  const date = panel => panel.addedAt ? Date.parse(panel.addedAt) : -Infinity;
  return panels.toSorted((a, b) => Number(Boolean(a.early)) - Number(Boolean(b.early))
    || tiers[b.tier] - tiers[a.tier]
    || Number(belowFloor.has(a.id)) - Number(belowFloor.has(b.id))
    || date(b) - date(a)
    || a.id.localeCompare(b.id));
}

export function illustrateCatalogue(index, items, root, check = false, belowFloor = new Set()) {
  const occupied = new Set(index.panels.map(panel => panel.id));
  const byId = new Map(items.map(item => [item.item_id, item]));
  makeThumbs(root, items, index.panels, check);
  const panels = index.panels.map(panel => ({
    ...panel, tier: byId.get(panel.id).detail.tier, preview: `thumbs/${panel.id}.svg`,
  }));
  rankCatalogue(panels, belowFloor).forEach((panel, i) => { panel.wallRank = i + 1; });
  return {
    ...index, panels,
    openSlots: items.filter(item => !occupied.has(item.item_id) && !seedIds.has(item.item_id)),
  };
}

export function addedBy(file, cwd = ROOT) {
  const path = 'panels/' + file;
  const record = addedCredit(path, cwd);
  if (record.email) {
    // The shared kit retains responsibility for raw credit. Read installation
    // metadata from the same latest addition, even after a slot is reused.
    try {
      const [addition, seconds] = execFileSync('git', ['--literal-pathspecs', 'log', '-1', '--topo-order',
        '--diff-filter=A', '--format=%H %ct', '--', path], {
          cwd, encoding: 'utf8', timeout: 10000, maxBuffer: 256, stdio: ['ignore', 'pipe', 'ignore'],
        }).trim().split(' ');
      if (/^[0-9a-f]{40}$/.test(addition) && /^\d{1,12}$/.test(seconds)) {
        record.addition = addition;
        record.addedAt = new Date(Number(seconds) * 1000).toISOString();
      }
    } catch { /* Raw attribution remains available without a verifiable addition. */ }
  }
  return record;
}

export function main() {
  const dir = join(ROOT, 'panels');
  const specs = join(ROOT, 'desk', 'items');
  const legacy = loadLegacy(specs);
  const noHistory = process.argv.includes('--no-history');
  const entries = [];
  const belowFloor = new Set();
  let images;
  for (const id of PANEL_IDS) {
    const file = `${id}.json`;
    const source = join(dir, file);
    if (!existsSync(source)) continue;
    const decoded = decodeUtf8(readFileSync(source));
    if (decoded.reason) throw new Error(`${file}: ${decoded.reason}`);
    const history = noHistory ? { name: seedIds.has(id) ? 'msanchezgrice' : undefined } : addedBy(file);
    const assigned = loadSpec(specs, id);
    const spec = archiveSpec(assigned, id, legacy, decoded.text);
    const early = spec !== assigned;
    if (early) {
      images ??= loadExistingImages(dir, undefined, specs, legacy);
      const existing = images.filter(peer => peer.name !== file);
      if (!checkPanel(decoded.text, { expectedId: id, spec: assigned, existing }).ok) belowFloor.add(id);
    }
    entries.push({ id, text: decoded.text, spec, early, ...history });
  }
  const { index, skipped } = buildPanelsIndex(entries);
  if (skipped.length) {
    for (const entry of skipped) console.error(`${entry.id}: ${entry.reason}`);
    process.exitCode = 1;
    return;
  }
  for (const panel of index.panels) {
    if (!noHistory && panel.author !== 'unknown' && !panel.author.startsWith('~') && !panel.githubAuthor) {
      console.warn(`${panel.id} has a raw Git author. See GitHub attribution in README.md.`);
    }
  }
  const items = PANEL_IDS.map(id => JSON.parse(readFileSync(join(specs, id + '.json'), 'utf8')));
  const catalogue = illustrateCatalogue(index, items, ROOT, process.argv.includes('--check'), belowFloor);
  const output = `${JSON.stringify(catalogue, null, 2)}\n`;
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
