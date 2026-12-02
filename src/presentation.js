import { panelByline, profileUrl } from './credits.js';

import { inWallOrder, validCatalogue } from './catalogue.js';

export { profileUrl };
const INTERVAL = 15_000;

function makeTile(panel) {
  const profile = profileUrl(panel);
  const tile = document.createElement(profile ? 'a' : 'div');
  tile.className = 'wall-tile';
  if (profile) tile.href = profile;
  const art = document.createElement('img');
  art.src = panel.preview ?? 'thumbs/' + panel.id + '.svg';
  art.alt = '';
  const title = document.createElement('strong');
  title.textContent = panel.title;
  const credit = document.createElement('span');
  credit.textContent = panelByline(panel);
  tile.append(art, title, credit);
  return tile;
}

export function enablePresentation(initial) {
  const byId = id => document.getElementById(id);
  const wall = byId('presentation');
  const launch = byId('present-wall');
  const tiles = byId('wall-tiles');
  const status = byId('live-count');
  const record = byId('record-wall');
  const restore = byId('restore-wall');
  let snapshot = '';
  let timer;
  let pending;
  let interval = INTERVAL;
  let ownsFullscreen = false;

  function display(index) {
    if (!validCatalogue(index)) {
      throw new Error('Unavailable wall');
    }
    const prints = inWallOrder(index.panels);
    const key = JSON.stringify(prints.map(p => [p.id, p.title, p.author, p.githubAuthor, p.preview, p.early]));
    if (snapshot !== key) {
      const focused = document.activeElement.dataset.print;
      const children = prints.map(panel => {
        const tile = makeTile(panel);
        tile.dataset.print = panel.id;
        return tile;
      });
      const early = byId('wall-early-tiles');
      const currentTiles = [], earlyTiles = [];
      prints.forEach((panel, index) => (panel.early ? earlyTiles : currentTiles).push(children[index]));
      tiles.replaceChildren(...currentTiles);
      tiles.hidden = !currentTiles.length;
      early.replaceChildren(...earlyTiles);
      early.hidden = byId('wall-early-heading').hidden = !earlyTiles.length;
      if (focused) {
        const replacement = children.find(tile => tile.dataset.print === focused && tile.href);
        const visibleControl = restore.hidden === false ? restore : byId('close-wall');
        (replacement ?? visibleControl).focus();
      }
      snapshot = key;
      byId('empty-wall').hidden = prints.length > 0;
    }
    const summary = prints.length + (prints.length === 1 ? ' print' : ' prints');
    if (status.textContent !== summary) status.textContent = summary;
  }

  function stop() {
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
  }

  async function refresh() {
    stop();
    if (!wall.open || document.hidden) return;
    const controller = new AbortController();
    pending = controller;
    try {
      const response = await fetch('./panels/index.json', { cache: 'no-cache',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) });
      if (!response.ok) throw new Error();
      const index = await response.json();
      if (pending !== controller) return;
      display(index);
      interval = INTERVAL;
    } catch {
      if (pending !== controller) return;
      status.textContent = 'Refresh unavailable · retrying';
      interval = Math.min(60_000, interval * 2);
    }
    pending = undefined;
    timer = setTimeout(refresh, interval);
  }

  function recording(on) {
    wall.classList.toggle('recording', on);
    restore.hidden = !on;
    if (on) wall.focus();
    else record.focus();
  }
  record.onclick = () => recording(true);
  restore.onclick = () => recording(false);
  wall.addEventListener('keydown', event => {
    if (event.key === 'Escape' && wall.classList.contains('recording')) {
      event.preventDefault();
      recording(false);
    }
  });

  launch.hidden = false;
  launch.onclick = () => {
    if (!snapshot) display(initial);
    wall.showModal();
    if (!document.fullscreenElement && document.fullscreenEnabled) {
      document.documentElement.requestFullscreen().then(() => {
        ownsFullscreen = true;
        if (!wall.open) document.exitFullscreen().catch(() => {});
      }).catch(() => {});
    }
    interval = INTERVAL;
    refresh();
  };
  byId('close-wall').onclick = () => wall.close();
  wall.addEventListener('close', () => {
    stop();
    restore.hidden = true;
    wall.classList.remove('recording');
    if (ownsFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    ownsFullscreen = false;
    launch.focus();
  });
  document.addEventListener('visibilitychange', refresh);
}
