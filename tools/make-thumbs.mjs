// Indexed PNG keeps all 4,096 samples, even for a finely divided print.
import { crc32, deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, render, PALETTE, SIZE } from '../src/paint.js';
import { slotStudy } from './desk-check/slot-studies.mjs';
import { PANEL_IDS } from './desk-check/panel.mjs';

function chunk(type, data) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length);
  header.write(type, 4);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(data, crc32(header.subarray(4))));
  return Buffer.concat([header, data, checksum]);
}

function image(pixels, palette) {
  const scanlines = Buffer.alloc((SIZE + 1) * SIZE);
  for (let y = 0; y < SIZE; y++) {
    scanlines.set(pixels.subarray(y * SIZE, (y + 1) * SIZE), y * (SIZE + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8;
  header[9] = 3;
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('PLTE', Buffer.from(palette.map(hex => hex.slice(1)).join(''), 'hex')),
    chunk('IDAT', deflateSync(scanlines, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return 'data:image/png;base64,' + png.toString('base64');
}

const svg = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
const ink = ['#141d2a', '#273546', '#384b5d', '#4d6573', '#708880', '#9fae95', '#cdc4a4', '#62777a'];

function plate(item, panel) {
  const id = item.item_id;
  if (panel) {
    const uri = image(render(compile(panel.expression)), PALETTE);
    return `<svg ${svg} width="160" height="160" viewBox="0 0 64 64"><title>${id} · ${panel.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</title><image width="64" height="64" image-rendering="pixelated" xlink:href="${uri}"/></svg>\n`;
  }
  const uri = image(slotStudy(id), ink);
  const tier = item.detail.tier;
  const position = PANEL_IDS.indexOf(id);
  // A strip across the frame places the commission among all 33 plates.
  return `<svg ${svg} width="160" height="160" viewBox="0 0 160 160">
<title>${id} · ${tier} composition study</title>
<rect width="160" height="160" fill="#131920"/>
<image x="16" y="6" width="128" height="128" image-rendering="pixelated" xlink:href="${uri}"/>
<path d="M8 138h144" stroke="#57616b"/>
<rect x="${8 + position * 4.4}" y="136" width="4" height="4" fill="#f1bf75"/>
<g fill="#e8e6d9" font-family="monospace" font-size="11"><text x="8" y="153">${id}</text><text x="152" y="153" text-anchor="end">${tier}</text></g></svg>\n`;
}

export function makeThumbs(root, items, panels, check = false) {
  const folder = join(root, 'thumbs');
  if (!check) mkdirSync(folder, { recursive: true });
  const byId = new Map(panels.map(panel => [panel.id, panel]));
  for (const item of items) {
    const id = item.item_id;
    if (!PANEL_IDS.includes(id)) throw new Error('unexpected thumbnail ID');
    const panel = byId.get(id);
    const artwork = plate(item, panel);
    if (Buffer.byteLength(artwork) >= 20000) throw new Error(`${id} preview exceeds the size limit`);
    const piece = join(folder, id + '.svg');
    for (const path of [join(folder, 'slot-' + id + '.svg'), ...(panel ? [piece] : [])]) {
      if (existsSync(path) && readFileSync(path, 'utf8') === artwork) continue;
      if (check) throw new Error(`${path} is out of date`);
      writeFileSync(path, artwork);
    }
    if (!panel && existsSync(piece)) {
      if (check) throw new Error(`${id} preview belongs to a removed panel`);
      unlinkSync(piece);
    }
  }
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const items = PANEL_IDS.map(id => read(join(root, 'desk/items', id + '.json')));
  const panels = items.filter(item => existsSync(join(root, item.slot_path))).map(item => read(join(root, item.slot_path)));
  makeThumbs(root, items, panels, process.argv.includes('--check'));
}
