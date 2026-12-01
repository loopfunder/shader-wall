#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tiers = [
  {
    name: 'A warm-up', points: 10,
    spec: { max_nodes: 9, min_colours: 4, max_colour_percent: 60 },
    prompts: ['Crossing waves', 'Folded paper', 'Diagonal current', 'Offset chevrons', 'Striped prism',
      'Tidal pull', 'Oblique light', 'Quilt repeat', 'Twin folds', 'Harmonic drift'],
  },
  {
    name: 'Two textures', points: 20,
    spec: { max_nodes: 24, min_colours: 5, max_colour_percent: 50 },
    prompts: ['Contour weave', 'Magnetic silk', 'Prismatic fan', 'Refracted tide', 'Woven hills',
      'Signal crossing', 'Interference field', 'Fractured mirror', 'Soft lattice', 'Modular bloom'],
  },
  {
    name: 'Balanced composition', points: 30,
    spec: { max_nodes: 64, min_colours: 6, max_colour_percent: 40 },
    prompts: ['Deep relief', 'Orbit map', 'Spectral basin', 'Velvet circuit', 'Braided estuary',
      'Layered echo', 'Halation', 'Twisted textile', 'Pressure map', 'Paper engine'],
  },
];

function makeItem(n, tier, prompt) {
  const id = `v${String(n).padStart(3, '0')}`;
  const slot = `panels/${id}.json`;
  const spec = tier.spec;
  const local = `node tools/desk-check/local.mjs ${slot}`;
  return {
    item_id: id,
    title: `${tier.name} - ${prompt}`,
    brief: [
      `Create an original generative picture for ${slot}. Try interpreting “${prompt}”, or choose your own subject.`,
      `Use an expression tree with at most ${spec.max_nodes} nodes. Use both x and y in the rendered image. Start with add, abs or sin and vary the frequencies or mix in another shape.`,
      'Follow docs/FORMAT.md. Give the picture a title and describe its actual appearance for someone who cannot see it.',
      `Check your file with ${local}. Add only ${slot} and title the pull request ${id}.`,
    ].join('\n\n'),
    acceptance: `One new file at ${slot}, at most 4,096 bytes, following docs/FORMAT.md. At most ${spec.max_nodes} nodes. At least ${spec.min_colours} colours covering 1% each and none over ${spec.max_colour_percent}%. Varies along both axes and passes the base gallery copy comparison. ${local} must print ACCEPTED.`,
    slot_path: slot,
    check_kind: 'auto',
    points: tier.points,
    depends_on: [],
    spec: { ...spec },
  };
}

export function buildAllItems() {
  const seeds = ['Tidal diamond', 'Interference pool', 'Contour loom'];
  return [
    ...tiers.map((tier, i) => makeItem(i + 1, tier, seeds[i])),
    ...tiers.flatMap((tier, i) => tier.prompts.map((prompt, j) => makeItem(i * 10 + j + 4, tier, prompt))),
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = join(ROOT, 'desk', 'items');
  mkdirSync(dir, { recursive: true });
  const items = buildAllItems();
  for (const item of items) writeFileSync(join(dir, `${item.item_id}.json`), `${JSON.stringify(item, null, 2)}\n`);
  console.log(`Wrote ${items.length} panel items.`);
}
