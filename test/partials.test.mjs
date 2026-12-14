const { loadPartialHtml } = await import('../public/dist/os/partial-loader.js');
await import('../public/dist/programs/html-partial.js');

import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM(
  '<body><template id="partial:./scenes/a.html"><p>embedded</p></template></body>',
  { url: 'http://localhost/' }
);
for (const key of ['window', 'document', 'HTMLElement', 'HTMLTemplateElement', 'CustomEvent', 'customElements', 'DOMException']) {
  globalThis[key] = key === 'window' ? window : window[key];
}
let requests = 0;
globalThis.fetch = async (url) => {
  requests += 1;
  return url.endsWith('missing.html')
    ? { ok: false, status: 404 }
    : { ok: true, text: async () => '<b>hi</b>' };
};

const { loadPartialHtml } = await import('../public/dist/lib/partial-loader.js');
await import('../public/dist/os/html-partial.js');

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const add = (src, extra = '') => {
  const host = document.createElement('div');
  host.innerHTML = `<html-partial src="${src}" ${extra}></html-partial>`;
  document.body.appendChild(host);
  return host;
};

test('an embedded template is used without a request', async () => {
  assert.equal(await loadPartialHtml('./scenes/a.html'), '<p>embedded</p>');
  assert.equal(requests, 0);
});

test('partial:load reaches document after unwrapping', async () => {
  let events = 0;
  document.addEventListener('partial:load', () => (events += 1));
  const host = add('./b.html', 'no-cache');
  await tick();
  assert.equal(host.innerHTML, '<b>hi</b>');
  assert.equal(events, 1);
  assert.equal(requests, 1);
});

test('a failed partial leaves no unhandled rejection', async () => {
  let errors = 0;
  document.addEventListener('partial:error', () => (errors += 1));
  add('./missing.html');
  await tick();
  assert.equal(errors, 1);
});

test('<html-partial> uses an embedded template too', async () => {
  const before = requests;
  const host = add('./scenes/a.html');
  await tick();
  assert.equal(host.innerHTML, '<p>embedded</p>');
  assert.equal(requests, before);
});
