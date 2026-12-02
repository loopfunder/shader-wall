import { compile, PALETTE, render, SIZE } from './paint.js';

import { deskCreditName, panelByline, panelName, placedBy, profileUrl } from './credits.js';
import { Wall, watch, readJson, desk, stateLabel, relativeTime } from './live.js';
import { presence, focusPoint } from './presence.js';
import { playback } from './playback.js';
import { enablePresentation } from './presentation.js';
import { createSlotCard, renderInkStudy, inWallOrder, validCatalogue } from './catalogue.js';
import { wallCount, slotCountText } from './count.js';

const get = (selector) => document.querySelector(selector);
const gallery = get('#gallery');
const earlyGallery = get('#early-gallery');
const slotGallery = get('#slot-gallery');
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
let chosenFeature;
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
  item.dataset.slot = panel.id;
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
  facts.append(element('p', panelByline(panel), 'byline'),
    element('p', `${panel.stats.colours} colours · ${panel.stats.nodes} nodes`, 'card-numbers'));
  facts.append(element('span', '', 'placement'));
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
  get('#feature-credit').textContent = `${panelByline(panel)} · ${panel.stats.nodes} nodes · ${panel.stats.colours} colours`;
  get('#feature-id').textContent = `Plate ${panel.id.toUpperCase()}`;
  featureLink.href = '#' + panel.id;
  featureLink.dataset.slot = panel.id;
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
  const slot = slotNodes.get(id);
  const statusText = id && !slot && !['wall', 'open-slots'].includes(id) && selected < 0 ? `Panel unavailable · ${count} on the wall` :
    countNow().line;
  if (status.textContent !== statusText) status.textContent = statusText;
  if (selected < 0) {
    document.title = pageTitle;
    if (viewer.open) {
      viewer.close();
      (returnTo?.isConnected ? returnTo : cards.get(viewer.dataset.panel)?.isConnected ? cards.get(viewer.dataset.panel) : get('.wordmark')).focus({ preventScroll: true });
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
  people.move(focusPoint(panel.id));
  get('#panel-position').textContent = `${panel.id.toUpperCase()} / ${selected + 1} of ${panels.length}`;
  get('#panel-title').textContent = panel.title;
  const author = get('#panel-author');
  const profile = profileUrl(panel);
  if (profile) {
    const link = element('a', panelName(panel));
    link.href = profile;
    author.replaceChildren('By ', link);
  } else author.textContent = panelByline(panel);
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
  if (!replayFrame) chosenFeature = panels[featured].id;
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

const wall = new Wall();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const slotNodes = new Map();
const slotItems = new WeakMap();
const filter = get('#tier-filter');
let visitorPreference = !reduced.matches;
let visitors = { count: null, markers: [] };
let indexText, lastSlotHash;
let lastLines = new Map();
let board = null;
const countNow = () => wallCount((wall.index?.panels ?? []).map(p => p.id), board);
let replayFrame, replayEnd = false, liveFeature;

function paintVisitors() {
  for (const marker of document.querySelectorAll('.visitor-pin')) marker.remove();
  get('#people-count').textContent = visitors.count == null ? '' : visitors.count + (visitors.count === 1 ? ' person here' : ' people here');
  for (const peer of visitors.markers) {
    const selector = '[data-slot="' + peer.id + '"]';
    const card = get('.collection').querySelector(selector + ' .card-mat, ' + selector + ' summary, .pending-slot' + selector);
    if (!card || !card.isConnected) continue;
    const pin = element('span', undefined, 'visitor-pin');
    pin.setAttribute('role', 'img');
    pin.setAttribute('aria-label', peer.label + ' at ' + peer.id.toUpperCase());
    pin.title = peer.label;
    pin.style.left = (peer.x * 100) + '%';
    pin.style.top = (peer.y * 100) + '%';
    card.append(pin);
  }
}

const people = presence(state => { visitors = state; paintVisitors(); });
function pointAt(event) {
  const card = event.target.closest('[data-slot]');
  if (!card) return;
  const rect = (card.querySelector('.card-mat,summary') ?? card).getBoundingClientRect();
  const x = event.type === 'focusin' ? .5 : (event.clientX - rect.left) / rect.width;
  const y = event.type === 'focusin' ? .5 : (event.clientY - rect.top) / rect.height;
  people.move(focusPoint(card.dataset.slot, x, y));
}
get('#wall').addEventListener('pointermove', pointAt);
get('#wall').addEventListener('focusin', pointAt);
viewer.addEventListener('focusin', () => {
  if (viewer.dataset.panel) people.move(focusPoint(viewer.dataset.panel));
});

function reconcile(parent, children) {
  const keep = new Set(children);
  for (const child of [...parent.children]) if (!keep.has(child)) child.remove();
  children.forEach((child, index) => {
    if (parent.children[index] !== child) parent.insertBefore(child, parent.children[index] ?? null);
  });
}

function workshop(visible) {
  get('#open-slots').hidden = get('#workshop-nav').hidden = !visible || !Array.isArray(wall.index?.openSlots);
  if (!visible || !wall.index) return [];
  const rows = wall.index.openSlots ?? [];
  const children = [];
  for (const item of rows) {
    const id = item.item_id;
    let node = slotNodes.get(id);
    if (!node || slotItems.get(node) !== item) {
      const wasOpen = node?.querySelector('details').open;
      node = createSlotCard(document, item, get('.contribute').href);
      node.dataset.slot = id;
      node.querySelector('details').open = Boolean(wasOpen);
      slotNodes.set(id, node);
      slotItems.set(node, item);
    }
    const row = wall.marker(id), label = stateLabel(row) || 'Open slot';
    node.dataset.state = row?.state ?? row?.kind ?? 'open';
    const summary = node.querySelector('summary');
    summary.title = label;
    const marker = summary.querySelector('.slot-state');
    if (marker.textContent !== label) marker.textContent = label;
    const link = node.querySelector('a');
    if (row && document.activeElement === link) summary.focus();
    link.hidden = Boolean(row);
    if (!filter.value || item.detail.tier === filter.value) {
      children.push(node);
    }
  }
  const ids = new Set(rows.map(row => row.item_id));
  for (const id of slotNodes.keys()) if (!ids.has(id)) slotNodes.delete(id);
  const count = slotCountText(countNow(), filter.value);
  if (get('#slot-count').textContent !== count) get('#slot-count').textContent = count;
  return children;
}

// The desk can advance while Pages still serves an earlier installation.
function pendingMarkers() {
  const represented = new Set([...(wall.index?.openSlots ?? []).map(s => s.item_id), ...wall.panels.map(p => p.id)]);
  const rows = [];
  for (const id of new Set([...wall.live.keys(), ...wall.latest.keys()])) {
    const row = wall.marker(id);
    if (!represented.has(id) && row) rows.push(row);
  }
  return rows;
}

function placement(panel, event) {
  return placedBy(event?.kind === 'accepted' ? deskCreditName(event.handle) : panelName(panel));
}

function updateStrip() {
  const lines = [];
  for (const item of wall.index.openSlots ?? []) {
    const row = wall.marker(item.item_id);
    if (row) lines.push({ id: item.item_id, label: stateLabel(row), title: item.title, at: row.since ?? row.at });
  }
  for (const row of pendingMarkers()) {
    lines.push({ id: row.item_id, title: row.title || row.item_id.toUpperCase(), label: stateLabel(row), at: row.since ?? row.at });
  }
  const arrivals = wall.panels.map(panel => {
    const event = wall.latest.get(panel.id);
    return { id: panel.id, title: panel.title, label: placement(panel, event),
      at: event?.kind === 'accepted' ? event.at : panel.addedAt ?? wall.observed.get(panel.id) };
  }).sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  lines.push(...arrivals.slice(0, 5));
  const next = new Map(lines.map(line => [line.id, line]));
  const changes = lines.filter(line => lastLines.get(line.id)?.label !== line.label).map(line => line.title + ' · ' + line.label);
  for (const [id, line] of lastLines) {
    // Removals are not announced: a removed piece simply leaves the wall.
    if (!next.has(id) && ['released', 'rejected'].includes(wall.latest.get(id)?.kind)) changes.push(line.title + ' · Slot reopened');
  }
  if (changes.length) get('#announcement').textContent = changes.join('. ');
  lastLines = next;
  const list = get('#activity-list');
  const labels = lines.map(line => line.title + ' · ' + line.label + ' · ' + relativeTime(line.at));
  if (!labels.length) labels.push('Waiting for the first print.');
  if (labels.join('\n') !== [...list.children].map(el => el.textContent).join('\n')) {
    list.replaceChildren(...labels.map(label => element('li', label)));
  }
}

const artNodes = new WeakMap();
function display(frame = null, end = false, arrivals = []) {
  replayFrame = frame;
  replayEnd = end;
  const liveLayout = !frame || end;
  const current = liveLayout ? inWallOrder(frame?.panels ?? wall.panels) : frame.panels;
  const changed = current.length !== panels.length || current.some((panel, i) => panel !== panels[i]);
  const restoringFeature = end || (!frame && liveFeature);
  let featureId = frame ? panels[featured]?.id : chosenFeature;
  if (restoringFeature) featureId = liveFeature;
  const focusedSlot = document.activeElement?.closest('[data-slot]')?.dataset.slot;
  panels = current;
  const nodes = panels.map(panel => {
    if (!artNodes.has(panel)) artNodes.set(panel, createCard(panel));
    const node = artNodes.get(panel);
    const row = wall.latest.get(panel.id);
    const placed = row?.kind === 'accepted' || wall.observed.has(panel.id) || Boolean(frame && !end);
    node.querySelector('.placement').textContent = frame?.placements?.get(panel.id) ?? (placed ? placement(panel, row) : '');
    if (arrivals?.includes(panel.id) && !reduced.matches) node.animate([
      { opacity: .3, transform: 'translateY(-10px)', outline: '3px solid var(--accent)' },
      { opacity: 1, transform: 'none', outline: '0 solid transparent' }
    ], { duration: 850 });
    return node;
  });
  const mounts = [];
  if (liveLayout) for (const row of pendingMarkers()) {
    const node = element('li', undefined, 'slot-card pending-slot');
    node.dataset.slot = row.item_id;
    node.dataset.state = row.state ?? row.kind;
    node.tabIndex = 0;
    node.title = stateLabel(row);
    node.append(element('p', 'Slot ' + row.item_id.toUpperCase(), 'card-index'),
      element('h3', row.title || 'Print slot'), element('p', node.title, 'slot-state'));
    mounts.push(node);
  }
  mounts.push(...workshop(liveLayout));
  mounts.sort((a, b) => a.dataset.slot.localeCompare(b.dataset.slot));
  reconcile(slotGallery, mounts);
  const contemporary = [], early = [];
  nodes.forEach((node, i) => (liveLayout && panels[i]?.early ? early : contemporary).push(node));
  reconcile(gallery, contemporary);
  reconcile(earlyGallery, early);
  get('#early-section').hidden = !early.length;
  get('#feature').hidden = !panels.length;
  if (panels.length && (changed || (restoringFeature && featureId !== panels[featured]?.id))) {
    featured = panels.findIndex(p => p.id === featureId);
    if (featured < 0) featured = panels.some(p => p.wallRank) ? 0 : Math.max(0, panels.findIndex(p => p.tier === 'showcase'));
    hangPrint();
  }
  get('#state').hidden = Boolean(nodes.length);
  get('#state-title').textContent = frame ? 'The empty wall' : 'Room for the first print';
  get('#state-detail').textContent = frame ? 'The replay begins before the first placement.' : 'The first accepted print will hang here.';
  if (!frame) updateStrip();
  if (focusedSlot && document.activeElement === document.body && !frame) {
    (cards.get(focusedSlot)?.isConnected ? cards.get(focusedSlot) : slotNodes.get(focusedSlot)?.querySelector('summary'))?.focus({preventScroll:true});
  }
  if (changed || (!frame && !viewer.open)) syncViewer();
  if (frame) status.textContent = frame.count + (frame.count === 1 ? ' panel' : ' panels');
  paintVisitors();
}

function routeSlot() {
  const id = location.hash.slice(1);
  if (!id || replayFrame) return;
  const node = slotNodes.get(id);
  if (!node || lastSlotHash === id) return;
  if (!node.isConnected) { filter.value = ''; display(); }
  node.querySelector('details').open = true;
  node.querySelector('summary').focus();
  lastSlotHash = id;
}

const player = playback({ snapshot: () => wall.panels, draw: display, reduced,
  changeMode(enabled) {
    if (enabled) liveFeature = panels[featured]?.id;
    for (const el of [status, get('#feature-title'), get('#slot-count')]) el.setAttribute('aria-live', enabled ? 'off' : 'polite');
    syncServices();
    if (!enabled && wall.index) { display(); liveFeature = null; routeSlot(); }
  }
});

const pollIndex = watch(async signal => {
  const data = await readJson('./panels/index.json', signal);
  if (signal.aborted) return;
  if (!validCatalogue(data)) throw Error('Invalid gallery index');
  const signature = JSON.stringify(data);
  if (indexText === signature) return;
  const previous = new Map(wall.index?.panels.map(panel => [panel.id, panel]));
  const oldSlots = new Map(wall.index?.openSlots?.map(item => [item.item_id, item]));
  const oldVisible = new Set(wall.panels.map(panel => panel.id));
  const first = !wall.index;
  const nextPanels = data.panels.map(panel => {
    const old = previous.get(panel.id);
    if (old?.signature === JSON.stringify(panel)) return old;
    return { ...panel, signature: JSON.stringify(panel), pixels: render(compile(panel.expression)) };
  });
  const openSlots = data.openSlots?.map(item => {
    const old = oldSlots.get(item.item_id);
    return old && JSON.stringify(old) === JSON.stringify(item) ? old : item;
  });
  wall.publish({ ...data, panels: nextPanels, openSlots });
  if (first) enablePresentation(data);
  indexText = signature;
  get('#happening').hidden = get('#replay-link').hidden = false;
  if (first && new URLSearchParams(location.search).get('replay') === '1') void player.mode(true);
  else {
    display(null, false, first ? [] : wall.panels.filter(p => !oldVisible.has(p.id)).map(p => p.id));
    routeSlot();
  }
  syncServices();
}, () => {
  if (wall.index) return;
  get('#feature').hidden = true;
  get('#state-title').textContent = 'The prints could not be loaded';
  get('#state-detail').textContent = 'The gallery will try the published catalogue again.';
  status.textContent = 'Catalogue unavailable';
});

const pollDesk = watch(async signal => {
  const url = desk('activity');
  if (wall.cursor) url.searchParams.set('since', wall.cursor);
  const page = await readJson(url, signal);
  if (signal.aborted) return;
  const before = new Set(wall.panels.map(p => p.id));
  if (page.events?.some(e => ['accepted', 'removed', 'released', 'rejected'].includes(e?.kind)) && board) void readBoard();
  wall.activity(page);
  if (wall.index) display(null, false, wall.panels.filter(p => !before.has(p.id)).map(p => p.id));
}, () => {
  wall.live.clear();
  if (wall.index) display();
});

function syncServices() {
  const enabled = !document.hidden && !player.active;
  pollIndex(enabled);
  pollDesk(enabled && !(new URLSearchParams(location.search).get('replay') === '1' && !wall.index));
  get('#visitors').hidden = player.active || !wall.index;
  get('#visitors').textContent = visitorPreference ? 'Hide visitors' : 'Show visitors';
  get('#visitors').setAttribute('aria-pressed', String(visitorPreference));
  void people.enable(Boolean(wall.index && enabled && visitorPreference));
}
filter.onchange = () => display(replayFrame, replayEnd);
get('#visitors').onclick = () => { visitorPreference = !visitorPreference; syncServices(); };
reduced.addEventListener('change', () => {
  if (reduced.matches) for (const animation of get('#wall').getAnimations({subtree:true})) animation.cancel();
  visitorPreference = !reduced.matches;
  syncServices();
});
window.addEventListener('hashchange', () => { lastSlotHash = null; syncViewer(); routeSlot(); });
document.addEventListener('visibilitychange', syncServices);
window.addEventListener('pagehide', () => { pollIndex(false); pollDesk(false); void people.enable(false); });
window.addEventListener('pageshow', syncServices);
syncServices();

// The count line reads the public desk board once at load (and again after a placement event).
async function readBoard() {
  try {
    board = await readJson(desk('board'), AbortSignal.timeout(8000));
  } catch {
    // Keep an earlier successful read; with none, the line shows built panels only.
  }
  if (wall.index && !replayFrame) display();
}
void readBoard();
