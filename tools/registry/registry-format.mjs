#!/usr/bin/env node
import { makeThumbs } from '../make-thumbs.mjs';
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Writes the Pages index from trusted base slot data. Credit comes from the
// latest adding commit, or the desk App's Builder line on that commit.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeUtf8 } from '../desk-check/lib/common.mjs';
import { archiveSpec, checkPanel, loadLegacy, loadSpec, PANEL_IDS } from '../desk-check/panel.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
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

export function illustrateCatalogue(index, items, root, check = false) {
  const occupied = new Set(index.panels.map(panel => panel.id));
  const byId = new Map(items.map(item => [item.item_id, item]));
  makeThumbs(root, items, index.panels, check);
  return {
    ...index,
    panels: index.panels.map(panel => ({
      ...panel, tier: byId.get(panel.id).detail.tier, preview: `thumbs/${panel.id}.svg`,
    })),
    openSlots: items.filter(item => !occupied.has(item.item_id) && !seedIds.has(item.item_id)),
  };
}

export function addedBy(file, cwd = ROOT) {
  return addedCredit("panels/" + file, cwd);
}

export function main() {
  const dir = join(ROOT, 'panels');
  const specs = join(ROOT, 'desk', 'items');
  const legacy = loadLegacy(specs);
  const noHistory = process.argv.includes('--no-history');
  const entries = [];
  for (const id of PANEL_IDS) {
    const file = `${id}.json`;
    const source = join(dir, file);
    if (!existsSync(source)) continue;
    const decoded = decodeUtf8(readFileSync(source));
    if (decoded.reason) throw new Error(`${file}: ${decoded.reason}`);
    const history = noHistory ? { name: seedIds.has(id) ? 'msanchezgrice' : undefined } : addedBy(file);
    entries.push({ id, text: decoded.text, spec: archiveSpec(loadSpec(specs, id), id, legacy, decoded.text), ...history });
  }
  const { index, skipped } = buildPanelsIndex(entries);
  if (skipped.length) {
    for (const entry of skipped) console.error(`${entry.id}: ${entry.reason}`);
    process.exitCode = 1;
    return;
  }
  const items = PANEL_IDS.map(id => JSON.parse(readFileSync(join(specs, id + '.json'), 'utf8')));
  const catalogue = illustrateCatalogue(index, items, ROOT, process.argv.includes('--check'));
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
