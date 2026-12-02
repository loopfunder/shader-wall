import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('the gallery offers the live presentation with recording and exit controls', () => {
  for (const label of ['Present wall', 'Recording mode', 'Show controls', 'Close wall']) {
    assert.ok(page.includes('>' + label + '</button>'), label);
  }
});

test('presentation profiles follow the source of the panel credit', async () => {
  const { profileUrl } = await import('../src/presentation.js');
  const author = 'msanchezgrice';
  assert.equal(profileUrl({ author }), null, 'a Git name has no known profile');
  assert.equal(profileUrl({ author, githubAuthor: { login: author, id: 1461711 } }), 'https://github.com/' + author);
  assert.equal(profileUrl({ author: '~iris' }), 'https://loopfunder.com/help-build/shader-wall/by/~iris');
  assert.equal(profileUrl({ author: 'unknown' }), null);
});

test('the recording surface has a touch-accessible way to bring controls back', () => {
  assert.match(page, /Tap the top right.*Escape/);
});

test('visible wall polls the published index and recovers from a missed refresh', async t => {
  const { enablePresentation } = await import('../src/presentation.js');
  const elements = new Map();
  const document = new EventTarget();
  class Node extends EventTarget {
    dataset = {};
    children = [];
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    focus() { document.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event('close')); }
    classList = { remove() {}, toggle() {} };
  }
  document.createElement = () => new Node();
  document.getElementById = id => {
    if (!elements.has(id)) elements.set(id, new Node());
    return elements.get(id);
  };
  const get = document.getElementById;
  document.activeElement = get('present-wall');
  globalThis.document = document;
  t.after(() => { delete globalThis.document; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let index = { version: 1, panels: [{ id: 'v001', title: 'Tide', author: 'lin' }] };
  let online = true;
  const request = t.mock.method(globalThis, 'fetch', async () => ({
    ok: online, json: async () => index,
  }));
  const settle = () => new Promise(resolve => setImmediate(resolve));
  enablePresentation(index);
  get('present-wall').onclick();
  await settle();
  assert.equal(request.mock.calls[0].arguments[0], './panels/index.json');
  const tiles = get('wall-tiles');
  const first = tiles.children[0];
  online = false;
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(tiles.children[0], first);
  assert.match(get('live-count').textContent, /retrying/);
  online = true;
  index = { version: 1, panels: [{ id: 'v002', title: 'Waves', author: '~ada' }] };
  t.mock.timers.tick(30_000);
  await settle();
  assert.deepEqual(tiles.children.map(tile => tile.dataset.print), ['v002']);
  assert.ok(tiles.children[0].href.endsWith('/by/~ada'));
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(60_000);
  assert.equal(request.mock.callCount(), 3);
  document.hidden = false;
  get('record-wall').onclick();
  tiles.children[0].focus();
  index.panels = [];
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(get('empty-wall').hidden, false);
  assert.equal(document.activeElement, get('restore-wall'), 'recording keeps focus on a visible control when the focused print disappears');
  get('close-wall').onclick();
  t.mock.timers.tick(60_000);
  assert.equal(request.mock.callCount(), 4);
  assert.equal(document.activeElement, get('present-wall'));
});
