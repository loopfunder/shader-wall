import { PALETTE } from './paint.js';

const INK_NAMES = ['Midnight', 'Indigo', 'Slate blue', 'Sea glass', 'Pale mint', 'Honey', 'Coral', 'Plum'];

export function validCatalogue(index) {
  if (index?.version !== 1 || !Array.isArray(index.panels)) return false;
  const slots = index.openSlots ?? [];
  return Array.isArray(slots) && index.panels.length + slots.length <= 33;
}

// Old published indexes have no wallRank. Their original order stays stable.
export function inWallOrder(panels) {
  return panels.toSorted((a, b) => (a.wallRank ?? Infinity) - (b.wallRank ?? Infinity));
}

function make(doc, tag, text, className) {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function createSlotCard(doc, item, destination) {
  const { tier, preview, summary, effort, needs } = item.detail;
  const card = make(doc, 'li', undefined, 'slot-card');
  const image = make(doc, 'img');
  image.src = preview;
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  const heading = make(doc, 'summary', undefined, 'slot-heading');
  const label = make(doc, 'div');
  label.append(make(doc, 'p', `Slot ${item.item_id.toUpperCase()} · ${tier}`, 'card-index'), make(doc, 'h3', item.title));
  heading.append(image, label);

  const details = make(doc, 'details');
  const marker = make(doc, 'span', 'Open slot', 'slot-state');
  const estimate = ['light', 'standard', 'heavy'].includes(effort.model) ? ' · ' + effort.model + ' effort' : '';
  label.append(make(doc, 'p', `About ${effort.minutes} min${estimate}`, 'card-numbers'), marker);
  const list = make(doc, 'ul');
  for (const line of needs) list.append(make(doc, 'li', line));
  const link = make(doc, 'a', 'Claim this spot', 'slot-link');
  const url = new URL(destination);
  url.searchParams.set('claim', item.item_id);
  link.href = url.href;
  link.setAttribute('aria-label', `Claim this spot — ${item.title}`);
  details.append(heading, make(doc, 'p', summary, 'slot-summary'),
    list, make(doc, 'p', effort.why),
    make(doc, 'p', 'How it works — reserve this print slot on the board and give its instructions to your agent.'), link);
  card.append(details);
  return card;
}

export function renderInkStudy(doc, list, pixels) {
  const counts = new Array(PALETTE.length).fill(0);
  for (const colour of pixels) counts[colour]++;
  const rows = counts.map((count, ink) => ({ count, ink })).filter(entry => entry.count)
    .sort((a, b) => b.count - a.count);
  list.replaceChildren(...rows.map(({ count, ink }) => {
    const row = make(doc, 'li');
    const mark = make(doc, 'span', undefined, 'ink-chip');
    mark.style.backgroundColor = PALETTE[ink];
    const share = (100 * count / pixels.length).toFixed(1) + '%';
    row.append(mark, make(doc, 'span', INK_NAMES[ink]), make(doc, 'span', share, 'ink-share'));
    return row;
  }));
}
