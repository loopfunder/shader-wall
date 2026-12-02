import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSlotCard, renderInkStudy } from '../src/catalogue.js';

// Only the element creation surface used by these two renderers is needed here.
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.style = {}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(key, value) { this[key] = value; }
  all(tag) { return this.children.flatMap(child => [...(child.tag === tag ? [child] : []), ...child.all(tag)]); }
}
const doc = { createElement: tag => new Element(tag) };
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('a workshop card renders the numbered study, sizing, requirements and destination', () => {
  const item = {
    item_id: 'v030', title: 'Knotted reed',
    detail: {
      preview: 'thumbs/slot-v030.svg', tier: 'showcase', summary: 'Break up the reed with offset knots.',
      effort: { minutes: 28, model: 'heavy', why: 'Tune the crossing bands.' }, needs: ['Separate the knots.'],
    },
  };
  const link = 'https://loopfunder.com/help-build/shader-wall';
  const card = createSlotCard(doc, item, link);
  assert.equal(card.all('img')[0].src, item.detail.preview);
  assert.equal(card.all('h3')[0].textContent, item.title);
  const copy = ['p', 'summary', 'li'].flatMap(tag => card.all(tag).map(node => node.textContent)).join(' ');
  for (const text of ['V030', 'showcase', '28 min', 'heavy effort', item.detail.summary, item.detail.effort.why, ...item.detail.needs]) {
    assert.ok(copy.includes(text), text);
  }
  assert.equal(card.all('a')[0].href, link + '?claim=v030');
  assert.equal(card.all('a')[0].textContent, 'Claim this spot');
});

test('the ink study counts actual pixels, orders by coverage and omits unused inks', () => {
  const inks = new Element('ol');
  const pixels = new Uint8Array(4096);
  pixels.fill(5, 0, 3072);
  renderInkStudy(doc, inks, pixels);
  assert.deepEqual(inks.all('li').map(row => row.all('span').map(s => s.textContent).filter(Boolean)), [
    ['Honey', '75.0%'], ['Midnight', '25.0%'],
  ]);
  renderInkStudy(doc, inks, new Uint8Array(4096).fill(7));
  assert.equal(inks.all('li').length, 1);
  assert.equal(inks.all('li')[0].all('span').at(-1).textContent, '100.0%');
});

test('the gallery includes the project credit and labelled workshop and ink study', () => {
  for (const text of ['Your name beside a Shader Wall panel', 'Open print slots', 'Ink coverage']) assert.ok(html.includes(text));
});
