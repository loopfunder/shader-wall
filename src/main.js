import { compile, PALETTE, render, SIZE } from './paint.js';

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
  const canvas = element('canvas', undefined, 'art');
  canvas.width = canvas.height = SIZE;
  canvas.setAttribute('aria-hidden', 'true');
  draw(canvas, panel.pixels);

  const info = element('div', undefined, 'card-info');
  const title = element('h3', panel.title);
  title.id = `title-${panel.id}`;
  const facts = element('div', undefined, 'card-facts');
  facts.append(element('p', panel.author, 'byline'),
    element('p', `${panel.stats.colours} colours · ${panel.stats.nodes} nodes`));
  info.append(title, facts);
  link.append(canvas, info);
  item.append(link);

  link.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    returnTo = link;
    history.pushState({ fromWall: true }, '', link.hash);
    syncViewer();
  });
  cards.set(panel.id, link);
  return item;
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
  status.textContent = id && selected < 0 ? `Panel unavailable · ${count} on the wall` :
    `${count} ${count === 1 ? 'panel' : 'panels'}`;
  if (selected < 0) {
    if (viewer.open) {
      viewer.close();
      (returnTo ?? cards.get(viewer.dataset.panel) ?? get('.wordmark')).focus({ preventScroll: true });
      returnTo = undefined;
    }
    return;
  }
  const panel = panels[selected];
  const scrolledToPreviousPanel = viewer.open && viewer.dataset.panel !== panel.id && viewer.scrollTop > 0;
  viewer.dataset.panel = panel.id;
  get('#panel-position').textContent = `${panel.id.toUpperCase()} / ${selected + 1} of ${panels.length}`;
  get('#panel-title').textContent = panel.title;
  get('#panel-author').textContent = 'By ' + panel.author;
  get('#panel-description').textContent = panel.description;
  const stats = get('#panel-stats');
  stats.replaceChildren();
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

async function load() {
  const response = await fetch('./panels/index.json');
  if (!response.ok) throw new Error('Missing gallery index');
  const index = await response.json();
  if (index.version !== 1 || !Array.isArray(index.panels) || index.panels.length > 33) throw new Error('Invalid gallery index');
  panels = index.panels.map((panel) => ({ ...panel, pixels: render(compile(panel.expression)) }));
  gallery.replaceChildren(...panels.map(createCard));
  window.addEventListener('hashchange', syncViewer);
  syncViewer();
}

load().catch(() => {
  status.textContent = 'The gallery could not load. Reload to try again.';
});
