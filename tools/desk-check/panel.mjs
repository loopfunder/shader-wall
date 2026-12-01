#!/usr/bin/env node
// Both the slot and the base paths are provided by the trusted workflow.
import { createHash } from 'node:crypto';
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
const FLOOR_FIELDS = ['min_patch_shapes', 'min_junction_blocks', 'min_quiet_quads', 'min_distance'];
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

export function validateSpec(spec, requireFloor = false) {
  const fields = requireFloor || spec?.min_patch_shapes !== undefined ? [...SPEC_FIELDS, ...FLOOR_FIELDS] : SPEC_FIELDS;
  if (!exactKeys(spec, fields)) throw new Error(`item spec requires exactly ${fields.join(', ')}`);
  const bounds = [[1, LIMITS.maxNodes], [4, COLOURS], [13, 60], [12, 256], [8, 64], [256, 3969], [164, AREA]];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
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

// Count only changes visible in the final palette raster. Numbering colours
// by first appearance makes differently inked copies of a patch one shape.
export function surfaceMetrics(pixels) {
  const patterns = new Set();
  const junctions = new Set();
  let quiet = 0;
  for (let y = 0; y < SIZE; y += 4) {
    for (let x = 0; x < SIZE; x += 4) {
      const names = new Int8Array(COLOURS).fill(-1);
      let next = 0;
      let signature = '';
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 4; dx++) {
          const ink = pixels[(y + dy) * SIZE + x + dx];
          if (names[ink] < 0) names[ink] = next++;
          signature += names[ink];
        }
      }
      patterns.add(signature);
    }
  }
  for (let y = 0; y < SIZE - 1; y++) {
    for (let x = 0; x < SIZE - 1; x++) {
      const i = y * SIZE + x;
      const inks = new Set([pixels[i], pixels[i + 1], pixels[i + SIZE], pixels[i + SIZE + 1]]);
      if (inks.size <= 2) quiet++;
      else if (x % BLOCK !== BLOCK - 1 && y % BLOCK !== BLOCK - 1) {
        junctions.add(Math.floor(y / BLOCK) * BLOCKS + Math.floor(x / BLOCK));
      }
    }
  }
  return { patch_shapes: patterns.size, junction_blocks: junctions.size, quiet_quads: quiet };
}

// Each square symmetry optionally swaps axes, then reverses either axis.
// Pooling into equal square blocks commutes with all eight transforms.
function permutation(x, y, side, symmetry) {
  if (symmetry & 4) [x, y] = [y, x];
  if (symmetry & 1) x = side - 1 - x;
  if (symmetry & 2) y = side - 1 - y;
  return y * side + x;
}

function coarseDistance(a, b, symmetry) {
  let difference = 0;
  for (let y = 0; y < BLOCKS; y++) {
    for (let x = 0; x < BLOCKS; x++) {
      const first = (y * BLOCKS + x) * COLOURS;
      const second = permutation(x, y, BLOCKS, symmetry) * COLOURS;
      for (let c = 0; c < COLOURS; c++) difference += Math.abs(a[first + c] - b[second + c]);

    }
  }
  return difference / 2;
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

function copyReason(a, b, links, minimum) {
  for (let symmetry = 0; symmetry < 8; symmetry++) {
    const distance = coarseDistance(a.coarse, b.coarse, symmetry);
    if (distance < minimum) return `${distance} discrepant block assignments in orientation ${symmetry}; need at least ${minimum}`;
  }
  const sorted = counts => Array.from(counts).sort((x, y) => x - y);
  const otherCounts = sorted(b.counts);
  if (sorted(a.counts).some((count, i) => count !== otherCounts[i])) return false;
  const target = colourLinks(b.pixels, 0);
  for (let symmetry = 0; symmetry < 8; symmetry++) {
    links[symmetry] ??= colourLinks(a.pixels, symmetry);
    if (shiftedCopy(links[symmetry], target)) return '0 changed pixels after alignment and relabelling; change the composition';
  }
  return false;
}

// The documented format example is a permanent visual reference for new work.
const example = inspect(render(compile(['add', ['sin', ['mul', 144, 'x']], ['sin', ['mul', 379, 'y']]])));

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
    let surface;
    if (spec.min_patch_shapes !== undefined) {
      surface = surfaceMetrics(image.pixels);
      for (const [key, found] of Object.entries(surface)) {
        const needed = spec[`min_${key}`];
        if (found < needed) throw new Error(`${found} ${key.replace('_', ' ')}; this slot needs at least ${needed}`);
      }
    }
    const links = [];
    if (surface) {
      const reason = copyReason(image, example, links, spec.min_distance);
      if (reason) throw new Error(`too close to the format example: ${reason}`);
    }
    for (const entry of existing) {
      const minimum = Math.max(spec.min_distance ?? COARSE_TOLERANCE + 1, entry.min_distance ?? 0);
      const reason = copyReason(image, entry, links, minimum);
      if (reason) throw new Error(`rendered image is too close to panels/${entry.name}: ${reason}`);
    }
    const stats = { nodes: program.nodes, colours, largest_count: largest, changes_x: image.changesX, changes_y: image.changesY, ...surface };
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
  validateSpec(item.spec, true);
  return item.spec;
}

export function loadLegacy(specs) {
  const records = parseStrictJson(boundedText(join(specs, '..', 'legacy.json')), { maxDepth: 2, maxLength: LIMITS.maxBytes });
  if (!records || typeof records !== 'object' || Array.isArray(records) ||
      Object.entries(records).some(([id, digest]) => !ids.has(id) || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))) {
    throw new Error('invalid base legacy digest list');
  }
  return records;
}

export function archiveSpec(spec, id, legacy, text) {
  if (legacy[id] !== createHash('sha256').update(text).digest('hex')) return spec;
  return Object.fromEntries(SPEC_FIELDS.map(key => [key, spec[key]]));
}

export function loadExistingImages(dir, skipId, specs = join(ROOT, 'desk', 'items'), legacy = loadLegacy(specs)) {
  const images = [];
  for (const id of PANEL_IDS) {
    if (id === skipId) continue;
    const name = `${id}.json`;
    try {
      const text = boundedText(join(dir, name));
      const spec = archiveSpec(loadSpec(specs, id), id, legacy, text);
      const result = checkPanel(text, { expectedId: id, spec });
      if (!result.ok) throw new Error(result.errors[0]);
      images.push({ name, min_distance: spec.min_distance, ...result.image });
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`invalid base panel ${name}: ${error.message}`);
    }
  }
  return images;
}

export function checkFromBase({ file, text, itemId, specs, existing, skipId, published = false }) {
  try {
    const spec = loadSpec(specs, itemId);
    const submission = text ?? boundedText(file);
    // A missing base archive previously looked identical to an empty one.
    const fd = openSync(existing, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    closeSync(fd);
    const legacy = loadLegacy(specs);
    return checkPanel(submission, { expectedId: itemId,
      spec: published ? archiveSpec(spec, itemId, legacy, submission) : spec,
      existing: loadExistingImages(existing, skipId, specs, legacy) });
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
