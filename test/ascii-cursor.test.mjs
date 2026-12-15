import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<body></body>', { pretendToBeVisual: true });
for (const key of ['window', 'document', 'HTMLElement', 'customElements', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  globalThis[key] = dom.window[key];
}
dom.window.matchMedia = () => ({ matches: false });
const context = new Proxy({}, { get: (target, key) => (key in target ? target[key] : () => {}), set: (target, key, value) => ((target[key] = value), true) });
dom.window.HTMLCanvasElement.prototype.getContext = () => context;

await import('../public/pulsar/programs/ascii-cursor.js');

const create = () => document.createElement('ascii-cursor');

test('a zero or empty cell size is ignored, it would make the stamp loops endless', () => {
  const cursor = create();
  const defaults = { colWidth: cursor.config.colWidth, rowHeight: cursor.config.rowHeight };

  for (const value of ['0', '', '  ', '-4', 'abc', 'Infinity']) {
    cursor.setAttribute('col-width', value);
    cursor.setAttribute('row-height', value);
    assert.equal(cursor.config.colWidth, defaults.colWidth, `col-width="${value}"`);
    assert.equal(cursor.config.rowHeight, defaults.rowHeight, `row-height="${value}"`);
  }

  cursor.setAttribute('col-width', '14');
  assert.equal(cursor.config.colWidth, 14);
});

test('configure() keeps the previous cell size when given an invalid one', () => {
  const cursor = create();
  cursor.configure({ colWidth: 0, rowHeight: Number.NaN, fontSize: -1, radius: 50 });
  assert.equal(cursor.config.colWidth, 10);
  assert.equal(cursor.config.rowHeight, 12);
  assert.equal(cursor.config.fontSize, 10);
  assert.equal(cursor.config.radius, 50);

  cursor.configure({ colWidth: 8 });
  assert.equal(cursor.config.colWidth, 8);
});

test('an empty numeric attribute no longer counts as zero', () => {
  const cursor = create();
  cursor.setAttribute('opacity', '');
  cursor.setAttribute('radius', '');
  assert.equal(cursor.config.maxOpacity, 0.85);
  assert.equal(cursor.config.radius, 38);
});
