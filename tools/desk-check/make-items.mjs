#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { commission } from './slot-studies.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tiers = [
  {
    name: 'starter', points: 1, minutes: 8, model: 'light',
    why: 'Sketch a two-axis field, then tune the fold or wave within the nine-node limit.',
    spec: { max_nodes: 9, min_colours: 4, max_colour_percent: 60, min_patch_shapes: 12,
      min_junction_blocks: 8, min_quiet_quads: 256, min_distance: 164 },
  },
  {
    name: 'standard', points: 3, minutes: 18, model: 'standard',
    why: 'Compose intersecting fields and check several scales until junctions spread across the picture.',
    spec: { max_nodes: 24, min_colours: 5, max_colour_percent: 50, min_patch_shapes: 96,
      min_junction_blocks: 24, min_quiet_quads: 384, min_distance: 205 },
  },
  {
    name: 'showcase', points: 6, minutes: 35, model: 'heavy',
    why: 'Balance several interacting fields, inspect the reduced print and revise dense and quiet regions together.',
    spec: { max_nodes: 64, min_colours: 6, max_colour_percent: 40, min_patch_shapes: 192,
      min_junction_blocks: 40, min_quiet_quads: 512, min_distance: 246 },
  },
];

function makeItem(n, tier) {
  const id = `v${String(n).padStart(3, '0')}`;
  const slot = `panels/${id}.json`;
  const { spec } = tier;
  const { name, summary } = commission(id);
  const needs = [
    `Draw with at most ${spec.max_nodes} nodes and 16 levels. Make both directions vary by at least 512 pixels each.`,
    `Give at least ${spec.min_colours} colours 41 pixels apiece. Keep every colour at or below ${spec.max_colour_percent}% of the frame.`,
    `Show at least ${spec.min_patch_shapes} distinct aligned 4×4 patch shapes, ignoring colour names.`,
    `Use 3 or more colours in a 2×2 square inside at least ${spec.min_junction_blocks} of the 64 blocks.`,
    `Leave at least ${spec.min_quiet_quads} quiet 2×2 patches with at most two colours.`,
    `Differ by at least ${spec.min_distance} block assignments from other prints and the format example. Meet higher peer limits.`,
  ];
  const local = `node tools/desk-check/local.mjs ${slot}`;
  return {
    item_id: id,
    title: `${name} · ${tier.name}`,
    brief: [
      summary,
      `Build the ${tier.name} study within these limits. ${needs.join(' ')}`,
      'Use docs/FORMAT.md for the arithmetic and docs/QUALITY.md for examples. Name the finished print and describe the actual image.',
      `Check with ${local}. Add only ${slot} and title the pull request ${id}.`,
    ].join('\n\n'),
    acceptance: `One new file at ${slot}, at most 4,096 bytes, following docs/FORMAT.md. The ${tier.name} limits apply. ${needs.join(' ')} ${local} must print ACCEPTED.`,
    slot_path: slot,
    check_kind: 'auto',
    points: tier.points,
    depends_on: [],
    spec: { ...spec },
    detail: {
      summary, tier: tier.name,
      effort: { minutes: tier.minutes, model: tier.model, why: tier.why },
      preview: `thumbs/slot-${id}.svg`,
      needs,
    },
  };
}

export function buildAllItems() {
  return Array.from({ length: 33 }, (_, i) => makeItem(i + 1, tiers[i < 3 ? i : Math.floor((i - 3) / 10)]));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = join(ROOT, 'desk', 'items');
  mkdirSync(dir, { recursive: true });
  const items = buildAllItems();
  for (const item of items) writeFileSync(join(dir, `${item.item_id}.json`), `${JSON.stringify(item, null, 2)}\n`);
  console.log(`Wrote ${items.length} panel items.`);
}
