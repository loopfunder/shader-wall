#!/usr/bin/env node
// Both the slot and the base paths are provided by the trusted workflow.
import { closeSync, constants, openSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compile, LIMITS, PALETTE, render, SIZE } from '../../src/paint.js';
import { boundedBytes, decodeUtf8, finish, safeText, summary } from './lib/common.mjs';
import { parseStrictJson } from './lib/strict-json.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PANEL_IDS = Object.freeze(Array.from({ length: 33 }, (_, i) => `v${String(i + 1).padStart(3, '0')}`));
const ids = new Set(PANEL_IDS);
const FIELDS = ['id', 'title', 'description', 'expression'];
const SPEC_FIELDS = ['max_nodes', 'min_colours', 'max_colour_percent'];
const AREA = SIZE * SIZE;
const BLOCK = 8;
const BLOCKS = SIZE / BLOCK;
const COLOURS = PALETTE.length;
const COARSE_TOLERANCE = Math.floor(AREA * 3 / 100);
const TEXT = /^[\p{L}\p{M}\p{N} .,'!?()’\-]+$/u;
const DISALLOWED_MARK = /\p{Default_Ignorable_Code_Point}|[0-9]\u20e3/u;
// Periods followed by whitespace and single-letter initials are ordinary prose.
const ADDRESS = /(?:^|[^\p{L}\p{M}\p{N}-])(?:www\.|[\p{L}\p{N}][\p{L}\p{M}\p{N}-]*\.(?:\p{L}[\p{L}\p{M}]{1,62}|xn--[a-z0-9-]+)(?![\p{L}\p{M}\p{N}-])|(?:\d{1,3}\.){3}\d{1,3}(?![\p{L}\p{M}\p{N}-]))/iu;

function exactKeys(data, keys) {
  return data && typeof data === 'object' && !Array.isArray(data) &&
    Object.keys(data).length === keys.length && keys.every((key) => Object.hasOwn(data, key));
}

function plainText(value, field, max) {
  if (typeof value !== 'string' || !/^[\p{L}\p{N}]/u.test(value) ||
      value !== value.trim() || [...value].length > max || !TEXT.test(value) || DISALLOWED_MARK.test(value) || ADDRESS.test(value.normalize('NFKC'))) {
    throw new Error(`${field} must be 1 to ${max} characters of plain text with no links, markup or outer spaces`);
  }
}

export function validateSpec(spec) {
  if (!exactKeys(spec, SPEC_FIELDS)) throw new Error(`item spec requires exactly ${SPEC_FIELDS.join(', ')}`);
  const bounds = [[1, LIMITS.maxNodes], [4, COLOURS], [13, 60]];
  for (let i = 0; i < SPEC_FIELDS.length; i++) {
    const field = SPEC_FIELDS[i];
    const [min, max] = bounds[i];
    if (!Number.isInteger(spec[field]) || spec[field] < min || spec[field] > max) {
      throw new Error(`item spec ${field} must be an integer from ${min} to ${max}`);
    }
  }
}

function parsePanel(text, expectedId) {
  if (typeof text !== 'string') throw new Error('submission must be UTF-8 text');
  if (text.length > LIMITS.maxBytes || Buffer.byteLength(text, 'utf8') > LIMITS.maxBytes) throw new Error('too large to verify: file exceeds 4,096 bytes');
  let panel;
  try {
    panel = parseStrictJson(text, { maxDepth: LIMITS.maxDepth + 1, maxLength: LIMITS.maxBytes, integersOnly: true });
  } catch (error) {
    const reason = safeText(error.message);
    throw new Error(reason.startsWith('nesting') ? `too large to verify: JSON ${reason}` : `invalid JSON: ${reason}`);
  }
  if (!panel || typeof panel !== 'object' || Array.isArray(panel)) throw new Error('panel must be a JSON object');
  if (!exactKeys(panel, FIELDS)) throw new Error(`use these exact fields: ${FIELDS.join(', ')}`);
  if (!ids.has(panel.id)) throw new Error('id must be from v001 to v033');
  if (panel.id !== expectedId) throw new Error(`id must equal the slot id ${expectedId}`);
  plainText(panel.title, 'title', 60);
  plainText(panel.description, 'description', 160);
  return panel;
}

function inspect(pixels) {
  const counts = new Uint16Array(COLOURS);
  const rows = new Uint8Array(SIZE * COLOURS);
  const cols = new Uint8Array(SIZE * COLOURS);
  const coarse = new Uint8Array(BLOCKS * BLOCKS * COLOURS);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const colour = pixels[y * SIZE + x];
      counts[colour]++;
      rows[y * COLOURS + colour]++;
      cols[x * COLOURS + colour]++;
      const block = Math.floor(y / BLOCK) * BLOCKS + Math.floor(x / BLOCK);
      coarse[block * COLOURS + colour]++;
    }
  }
  let changesX = AREA;
  let changesY = AREA;
  for (let offset = 0; offset < SIZE * COLOURS; offset += COLOURS) {
    changesX -= Math.max(...rows.subarray(offset, offset + COLOURS));
    changesY -= Math.max(...cols.subarray(offset, offset + COLOURS));
  }
  return { pixels, counts, coarse, changesX, changesY };
}

// Each square symmetry optionally swaps axes, then reverses either axis.
// Pooling into equal square blocks commutes with all eight transforms.
function permutation(x, y, side, symmetry) {
  if (symmetry & 4) [x, y] = [y, x];
  if (symmetry & 1) x = side - 1 - x;
  if (symmetry & 2) y = side - 1 - y;
  return y * side + x;
}

function nearCopy(a, b, symmetry) {
  let difference = 0;
  for (let y = 0; y < BLOCKS; y++) {
    for (let x = 0; x < BLOCKS; x++) {
      const first = (y * BLOCKS + x) * COLOURS;
      const second = permutation(x, y, BLOCKS, symmetry) * COLOURS;
      for (let c = 0; c < COLOURS; c++) difference += Math.abs(a[first + c] - b[second + c]);
      if (difference > 2 * COARSE_TOLERANCE) return false;
    }
  }
  return true;
}

const SYMBOLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// Encode the partition of the torus into colour classes without naming the
// colours. Within each row, connect all pixels of a colour in a horizontal
// cycle. Connect each to a like-coloured pixel in the preceding occupied row.
// The connected components are exactly the colour classes. Their edge offsets
// are invariant under translation and under every one-to-one colour change.
function colourLinks(pixels, symmetry) {
  const oriented = new Uint8Array(AREA);
  const lastRow = new Uint8Array(COLOURS);
  // At (x,y), remember the nearest column at or left of x for each colour,
  // wrapping within this row. Only entries for colours in the row are used.
  const nearest = new Uint8Array(AREA * COLOURS);
  for (let y = 0; y < SIZE; y++) {
    const lastColumn = new Uint8Array(COLOURS);
    for (let x = 0; x < SIZE; x++) {
      const colour = pixels[permutation(x, y, SIZE, symmetry)];
      oriented[y * SIZE + x] = colour;
      lastColumn[colour] = x;
      lastRow[colour] = y;
    }
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      lastColumn[oriented[i]] = x;
      nearest.set(lastColumn, i * COLOURS);
    }
  }
  const rows = [];
  for (let y = 0; y < SIZE; y++) {
    let row = '';
    for (let x = 0; x < SIZE; x++) {
      const colour = oriented[y * SIZE + x];
      const previousX = (x + SIZE - 1) % SIZE;
      const left = nearest[(y * SIZE + previousX) * COLOURS + colour];
      const up = lastRow[colour];
      const otherX = nearest[(up * SIZE + x) * COLOURS + colour];
      row += SYMBOLS[(x - left + SIZE) % SIZE] + SYMBOLS[(y - up + SIZE) % SIZE] + SYMBOLS[(x - otherX + SIZE) % SIZE];
    }
    rows.push(row);
    for (let x = 0; x < SIZE; x++) lastRow[oriented[y * SIZE + x]] = y;
  }
  return rows;
}

function shiftedCopy(rows, target) {
  // Only whole three-character pixels and whole rows can align. A matching
  // first row is necessary, and usually eliminates all translations at once.
  const first = target[0];
  const offsets = new Set();
  for (const row of rows) {
    const twice = row + row;
    for (let i = twice.indexOf(first); i >= 0 && i < row.length; i = twice.indexOf(first, i + 1)) {
      if (i % 3 === 0) offsets.add(i);
    }
  }
  if (!offsets.size) return false;
  const signature = '|' + target.join('|') + '|';
  for (const offset of offsets) {
    const shifted = rows.map(row => row.slice(offset) + row.slice(0, offset)).join('|');
    if (('|' + shifted + '|' + shifted + '|').includes(signature)) return true;
  }
  return false;
}

function sameImage(a, b, links) {
  for (let symmetry = 0; symmetry < 8; symmetry++) {
    if (nearCopy(a.coarse, b.coarse, symmetry)) return true;
  }
  const sorted = counts => Array.from(counts).sort((x, y) => x - y);
  const otherCounts = sorted(b.counts);
  if (sorted(a.counts).some((count, i) => count !== otherCounts[i])) return false;
  const target = colourLinks(b.pixels, 0);
  for (let symmetry = 0; symmetry < 8; symmetry++) {
    links[symmetry] ??= colourLinks(a.pixels, symmetry);
    if (shiftedCopy(links[symmetry], target)) return true;
  }
  return false;
}

export function checkPanel(text, { expectedId, spec, existing = [] } = {}) {
  try {
    validateSpec(spec);
    const panel = parsePanel(text, expectedId);
    const program = compile(panel.expression, spec.max_nodes);
    const image = inspect(render(program));
    const colours = image.counts.filter((count) => count * 100 >= AREA).length;
    const largest = Math.max(...image.counts);
    if (colours < spec.min_colours) {
      throw new Error(`use at least ${spec.min_colours} palette colours covering at least 1% each (found ${colours})`);
    }
    if (largest * 100 > AREA * spec.max_colour_percent) {
      throw new Error(`largest colour covers ${largest}/${AREA} pixels; spread the colours so none exceeds ${spec.max_colour_percent}%`);
    }
    if (image.changesX < AREA / 8) throw new Error('vary along x: at least 512 pixels must differ from their row’s most common colour');
    if (image.changesY < AREA / 8) throw new Error('vary along y: at least 512 pixels must differ from their column’s most common colour');
    if (existing.length > PANEL_IDS.length) throw new Error('too large to verify: base gallery exceeds the slot limit');
    const links = [];
    for (const entry of existing) {
      if (sameImage(image, entry, links)) throw new Error(`rendered image is too close to panels/${entry.name}; change the composition`);
    }
    const stats = { nodes: program.nodes, colours, largest_count: largest, changes_x: image.changesX, changes_y: image.changesY };
    return { ok: true, errors: [], stats, panel, image };
  } catch (error) {
    return { ok: false, errors: [safeText(error.message)], stats: null };
  }
}

function boundedText(path) {
  const decoded = decodeUtf8(boundedBytes(path, LIMITS.maxBytes));
  if (decoded.reason) throw new Error(decoded.reason);
  return decoded.text;
}

export function loadSpec(dir, id) {
  if (!ids.has(id)) throw new Error('item id must be from v001 to v033');
  let item;
  try {
    item = parseStrictJson(boundedText(join(dir, `${id}.json`)), { maxDepth: 5, maxLength: LIMITS.maxBytes, integersOnly: true });
  } catch (error) {
    const reason = error.code === 'ENOENT' ? 'item spec file is missing' : error.message;
    throw new Error(`desk/items/${id}.json: ${reason}`);
  }
  if (item?.item_id !== id || item?.slot_path !== `panels/${id}.json`) {
    throw new Error(`desk/items/${id}.json: item id and slot_path must match the slot`);
  }
  validateSpec(item.spec);
  return item.spec;
}

export function loadExistingImages(dir, skipId, specs = join(ROOT, 'desk', 'items')) {
  const images = [];
  for (const id of PANEL_IDS) {
    if (id === skipId) continue;
    const name = `${id}.json`;
    try {
      const text = boundedText(join(dir, name));
      const result = checkPanel(text, { expectedId: id, spec: loadSpec(specs, id) });
      if (!result.ok) throw new Error(result.errors[0]);
      images.push({ name, ...result.image });
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`invalid base panel ${name}: ${error.message}`);
    }
  }
  return images;
}

export function checkFromBase({ file, text, itemId, specs, existing, skipId }) {
  try {
    const spec = loadSpec(specs, itemId);
    const submission = text ?? boundedText(file);
    // A missing base archive previously looked identical to an empty one.
    const fd = openSync(existing, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    closeSync(fd);
    return checkPanel(submission, { expectedId: itemId, spec, existing: loadExistingImages(existing, skipId, specs) });
  } catch (error) {
    return { ok: false, errors: [safeText(error.message)], stats: null };
  }
}

export function statsSummary(id, stats) {
  if (!stats) return id;
  return `${id} (${stats.nodes} nodes, ${stats.colours} colours, largest ${stats.largest_count}/${AREA} pixels, x/y variation ${stats.changes_x}/${stats.changes_y} pixels)`;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(['gate', 'out', 'id', 'existing', 'specs'].map((name) => [name, { type: 'string' }])),
  });
  const out = values.out ? resolve(values.out) : null;
  let itemId;
  const conclude = (result) => {
    summary(`### desk-check: panel ${safeText(itemId, 10)} ${result.ok ? 'accepted' : 'rejected'}\n\n${safeText(result.ok ? result.summary : result.errors[0])}`);
    process.exitCode = finish(out, { stage: 'panel', accepted: result.ok, item_id: itemId, kind: result.kind,
      reason: result.errors?.[0], summary: result.summary, stats: result.stats });
  };
  try {
    let file;
    let skipId;
    if (values.gate) {
      const gate = JSON.parse(boundedText(values.gate));
      itemId = gate?.item_id;
      if (gate?.kind !== 'add' && gate?.kind !== 'remove') throw new Error('gate.json has an unknown kind');
      if (!ids.has(itemId) || gate.path !== `panels/${itemId}.json`) throw new Error('gate.json must name a matching slot path and item id');
      if (gate.kind === 'remove') {
        return conclude({ ok: true, kind: 'remove', summary: `removal of ${gate.path} by the desk` });
      }
      if (gate.file !== 'submission.json' || !values.existing || !values.specs) {
        throw new Error('panel step needs the gate’s submission.json and the base --existing and --specs directories');
      }
      file = join(dirname(values.gate), gate.file);
    } else {
      if (positionals.length !== 1) throw new Error('usage: node tools/desk-check/panel.mjs <panel.json> [--id v004] [--existing panels] [--specs desk/items]');
      [file] = positionals;
      itemId = values.id ?? basename(file, '.json');
      const existingDir = resolve(values.existing ?? join(ROOT, 'panels'));
      if (resolve(file) === join(existingDir, `${itemId}.json`)) skipId = itemId;
    }
    const result = checkFromBase({
      file, itemId, skipId, specs: values.specs ?? join(ROOT, 'desk', 'items'), existing: values.existing ?? join(ROOT, 'panels'),
    });
    return conclude({ ...result, summary: statsSummary(itemId, result.stats) });
  } catch (error) {
    return conclude({ ok: false, errors: [safeText(error.message)] });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
