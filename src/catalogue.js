import { PALETTE } from './paint.js';

const INK_NAMES = ['Midnight', 'Indigo', 'Slate blue', 'Sea glass', 'Pale mint', 'Honey', 'Coral', 'Plum'];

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
  const heading = make(doc, 'div', undefined, 'slot-heading');
  const label = make(doc, 'div');
  label.append(make(doc, 'p', `Slot ${item.item_id.toUpperCase()} · ${tier}`, 'card-index'), make(doc, 'h3', item.title));
  heading.append(image, label);

  const requirements = make(doc, 'details');
  const list = make(doc, 'ul');
  for (const line of needs) list.append(make(doc, 'li', line));
  requirements.append(make(doc, 'summary', 'What to make'), list, make(doc, 'p', effort.why));
  const link = make(doc, 'a', 'Add this piece with your own agent', 'slot-link');
  link.href = destination;
  link.setAttribute('aria-label', `Add this piece with your own agent — ${item.title}`);
  card.append(heading, make(doc, 'p', summary, 'slot-summary'),
    make(doc, 'p', `About ${effort.minutes} min · ${effort.model} model`, 'card-numbers'), requirements, link);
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
