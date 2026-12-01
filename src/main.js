import { compile, PALETTE, render, SIZE } from './paint.js';

import { enablePresentation } from './presentation.js';
import { createSlotCard, renderInkStudy } from './catalogue.js';

const get = (selector) => document.querySelector(selector);
const gallery = get('#gallery');
const status = get('#wall-status');
const viewer = get('#viewer');
const previous = get('#previous-panel');
const next = get('#next-panel');
const close = get('#close-panel');
const fullPanel = get('#full-panel');
const cards = new Map();
let panels = [];
let selected = -1;
let returnTo;
let closing = false;
let featured = 0;
const featureLink = get('#inspect-feature');
const pageTitle = document.title;

const rgb = PALETTE.map((hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)));
const share = (count) => `${(100 * count / (SIZE * SIZE)).toFixed(1)}%`;

function draw(canvas, pixels) {
  const context = canvas.getContext('2d');
  const image = context.createImageData(SIZE, SIZE);
  for (let i = 0; i < pixels.length; i++) {
    const offset = i * 4;
    image.data.set(rgb[pixels[i]], offset);
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

function element(tag, content, className) {
  const item = document.createElement(tag);
  if (content !== undefined) item.textContent = content;
  if (className) item.className = className;
  return item;
}

function createCard(panel) {
  const item = element('li');
  const link = element('a', undefined, 'art-card');
  link.href = '#' + panel.id;
  link.setAttribute('aria-labelledby', `title-${panel.id}`);
  const print = element('img', undefined, 'art');
  print.src = panel.preview ?? `thumbs/${panel.id}.svg`;
  print.width = print.height = 160;
  print.loading = 'lazy';
  print.alt = '';

  const info = element('div', undefined, 'card-info');
  const title = element('h3', panel.title);
  title.id = `title-${panel.id}`;
  const mat = element('div', undefined, 'card-mat');
  mat.append(print);
  const label = element('div', undefined, 'card-label');
  const swatches = element('span', undefined, 'swatches');
  swatches.setAttribute('aria-hidden', 'true');
  for (const colour of [...new Set(panel.pixels)].sort()) {
    const swatch = element('span');
    swatch.style.backgroundColor = PALETTE[colour];
    swatches.append(swatch);
  }
  label.append(element('span', `Plate ${panel.id.toUpperCase()}`, 'card-index'), swatches);
  const facts = element('div', undefined, 'card-facts');
  facts.id = `facts-${panel.id}`;
  link.setAttribute('aria-describedby', facts.id);
  facts.append(element('p', `By ${panel.author}`, 'byline'),
    element('p', `${panel.stats.colours} colours · ${panel.stats.nodes} nodes`, 'card-numbers'));
  info.append(label, title, facts);
  link.append(mat, info);
  item.append(link);
  link.addEventListener('click', openPrint);
  cards.set(panel.id, link);
  return item;
}

function openPrint(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  returnTo = event.currentTarget;
  history.pushState({ fromWall: true }, '', returnTo.hash);
  syncViewer();
}

function hangPrint() {
  const panel = panels[featured];
  const canvas = get('#featured-art');
  draw(canvas, panel.pixels);
  canvas.setAttribute('aria-label', `${panel.title}. ${panel.description}`);
  get('#feature-title').textContent = panel.title;
  get('#feature-credit').textContent = `By ${panel.author} · ${panel.stats.nodes} nodes · ${panel.stats.colours} colours`;
  get('#feature-id').textContent = `Plate ${panel.id.toUpperCase()}`;
  featureLink.href = '#' + panel.id;
  get('#feature-placeholder').hidden = true;
  featureLink.hidden = false;
  get('#cycle').hidden = panels.length < 2;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    canvas.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0)' }], { duration: 620, easing: 'ease-out' });
  }
}

function addStat(container, label, detail) {
  const row = element('div');
  row.append(element('dt', label), element('dd', detail));
  container.append(row);
}

function syncViewer() {
  closing = false;
  const id = location.hash.slice(1);
  selected = panels.findIndex((panel) => panel.id === id);
  const count = panels.length;
  status.textContent = id && !['wall', 'open-slots'].includes(id) && selected < 0 ? `Panel unavailable · ${count} on the wall` :
    `${count} ${count === 1 ? 'panel' : 'panels'}`;
  if (selected < 0) {
    document.title = pageTitle;
    if (viewer.open) {
      viewer.close();
      (returnTo ?? cards.get(viewer.dataset.panel) ?? get('.wordmark')).focus({ preventScroll: true });
      returnTo = undefined;
    }
    return;
  }
  const panel = panels[selected];
  document.title = `${panel.title} — Shader Wall`;
  get('#copy-status').textContent = '';
  get('#manual-link').hidden = true;
  get('#formula').open = false;
  get('#panel-expression').textContent = JSON.stringify(panel.expression);
  const scrolledToPreviousPanel = viewer.open && viewer.dataset.panel !== panel.id && viewer.scrollTop > 0;
  viewer.dataset.panel = panel.id;
  get('#panel-position').textContent = `${panel.id.toUpperCase()} / ${selected + 1} of ${panels.length}`;
  get('#panel-title').textContent = panel.title;
  get('#panel-author').textContent = 'By ' + panel.author;
  get('#panel-description').textContent = panel.description;
  renderInkStudy(document, get('#ink-list'), panel.pixels);
  const stats = get('#panel-stats');
  stats.replaceChildren();
  if (panel.tier) addStat(stats, 'Slot tier', panel.tier);
  addStat(stats, 'Expression', `${panel.stats.nodes} nodes`);
  addStat(stats, 'Palette', `${panel.stats.colours} colours`);
  addStat(stats, 'Largest colour', share(panel.stats.largest_count));
  addStat(stats, 'X / Y variation', `${share(panel.stats.changes_x)} / ${share(panel.stats.changes_y)}`);
  draw(fullPanel, panel.pixels);
  previous.disabled = next.disabled = panels.length < 2;
  if (!viewer.open) viewer.showModal();
  if (scrolledToPreviousPanel) {
    viewer.scrollTop = 0;
    close.focus({ preventScroll: true });
  }
}

function browse(offset) {
  const id = panels[(selected + offset + panels.length) % panels.length].id;
  history.replaceState(history.state, '', '#' + id);
  syncViewer();
}

function dismiss() {
  if (closing) return;
  if (history.state?.fromWall) {
    closing = true;
    history.back();
  } else {
    const url = new URL(location.href);
    url.hash = '';
    history.replaceState(null, '', url);
    syncViewer();
  }
}

close.addEventListener('click', dismiss);
featureLink.addEventListener('click', openPrint);
get('#cycle').addEventListener('click', () => {
  featured = (featured + 1) % panels.length;
  hangPrint();
});
get('#copy-link').addEventListener('click', async () => {
  const url = new URL(location.href);
  url.search = '';
  const panelId = viewer.dataset.panel;
  const stillOpen = () => viewer.open && viewer.dataset.panel === panelId;
  try {
    await navigator.clipboard.writeText(url.href);
    if (stillOpen()) get('#copy-status').textContent = 'Print link copied.';
  } catch {
    if (!stillOpen()) return;
    const field = get('#manual-link');
    field.value = url.href;
    field.hidden = false;
    field.focus();
    field.select();
    get('#copy-status').textContent = 'Copy this selected link.';
  }
});
previous.addEventListener('click', () => browse(-1));
next.addEventListener('click', () => browse(1));
viewer.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismiss();
});
viewer.addEventListener('keydown', (event) => {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  if (panels.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  browse(event.key === 'ArrowLeft' ? -1 : 1);
});

function showWorkshop(slots) {
  const filter = get('#tier-filter');
  function applyFilter() {
    const visible = slots.filter(slot => !filter.value || slot.detail.tier === filter.value);
    const destination = get('.contribute').href;
    get('#slot-list').replaceChildren(...visible.map(slot => createSlotCard(document, slot, destination)));
    const noun = visible.length === 1 ? 'slot' : 'slots';
    get('#slot-count').textContent = `${visible.length} open ${noun}`;
  }
  filter.addEventListener('change', applyFilter);
  filter.disabled = !slots.length;
  applyFilter();
  get('#open-slots').hidden = false;
}

async function load() {
  const response = await fetch('./panels/index.json');
  if (!response.ok) throw new Error('Missing gallery index');
  const index = await response.json();
  if (index.version !== 1 || !Array.isArray(index.panels) || index.panels.length > 33) throw new Error('Invalid gallery index');
  panels = index.panels.map((panel) => ({ ...panel, pixels: render(compile(panel.expression)) }));
  enablePresentation(index);
  gallery.replaceChildren(...panels.map(createCard));
  if (Array.isArray(index.openSlots)) {
    showWorkshop(index.openSlots);
    get('#workshop-nav').hidden = false;
  }
  if (panels.length) {
    featured = Math.max(0, panels.findIndex(panel => panel.tier === 'showcase'));
    get('#state').hidden = true;
    hangPrint();
  } else {
    get('#feature').hidden = true;
    get('#state-title').textContent = 'Room for the first print';
    get('#state-detail').textContent = 'The wall is ready. The first expression to pass the checks will hang here.';
  }
  window.addEventListener('hashchange', syncViewer);
  syncViewer();
}

load().catch(() => {
  get('#feature').hidden = true;
  get('#state').hidden = false;
  get('#state-title').textContent = 'The prints could not be loaded';
  get('#state-detail').textContent = 'Reload the page to try again. The collection is temporarily unavailable.';
  status.textContent = 'Catalogue unavailable';
});
