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

const { loadPartialHtml } = await import('../public/pulsar/os/partial-loader.js');
await import('../public/pulsar/programs/html-partial.js');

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

test('cached partials are keyed by custom asset attributes', async () => {
  const original = globalThis.fetch;
  let customAttributeRequests = 0;
  globalThis.fetch = async () => {
    customAttributeRequests += 1;
    return {
      ok: true,
      text: async () => '<img data-image="photo.png">',
    };
  };
  try {
    const defaultAttributes = await loadPartialHtml('./cache/custom-attributes.html');
    const customAttributes = await loadPartialHtml('./cache/custom-attributes.html', {
      assetAttributes: ['data-image'],
    });

    assert.equal(defaultAttributes, '<img data-image="photo.png">');
    assert.equal(
      customAttributes,
      '<img data-image="http://localhost/cache/photo.png">'
    );
    assert.equal(customAttributeRequests, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('<html-partial> uses an embedded template too', async () => {
  const before = requests;
  const host = add('./scenes/a.html');
  await tick();
  assert.equal(host.innerHTML, '<p>embedded</p>');
  assert.equal(requests, before);
});

async function rebased(html) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, text: async () => html });
  try {
    const out = await loadPartialHtml('./scenes/deep/p.html', { cache: false });
    const tpl = document.createElement('template');
    tpl.innerHTML = out;
    return tpl.content;
  } finally {
    globalThis.fetch = original;
  }
}

test('srcset candidates are rebased without breaking data: URIs', async () => {
  const dataUri = 'data:image/png;base64,AAAA';
  const content = await rebased(
    `<img srcset="a.png 1x, ../b.png 2x,c.png, ${dataUri} 3x">`
  );
  assert.equal(
    content.querySelector('img').getAttribute('srcset'),
    `http://localhost/scenes/deep/a.png 1x, http://localhost/scenes/b.png 2x, http://localhost/scenes/deep/c.png, ${dataUri} 3x`
  );
});

test('inline style urls and @import strings are rebased', async () => {
  const content = await rebased(
    `<style>@import "base.css"; .a { background: url('x.svg') }</style><div style="background:url(y.png)"></div>`
  );
  assert.match(content.querySelector('style').textContent, /@import "http:\/\/localhost\/scenes\/deep\/base\.css"/);
  assert.match(content.querySelector('style').textContent, /url\('http:\/\/localhost\/scenes\/deep\/x\.svg'\)/);
  assert.match(content.querySelector('div').getAttribute('style'), /url\(http:\/\/localhost\/scenes\/deep\/y\.png\)/);
});

test('SVG image and use references are rebased, fragment references are not', async () => {
  const content = await rebased(
    `<svg><image href="pic.png"/><use href="icons.svg#a"/><use href="#local"/><use xlink:href="more.svg#b"/></svg>`
  );
  const [image, ...uses] = [...content.querySelectorAll('image, use')];
  assert.equal(image.getAttribute('href'), 'http://localhost/scenes/deep/pic.png');
  assert.equal(uses[0].getAttribute('href'), 'http://localhost/scenes/deep/icons.svg#a');
  assert.equal(uses[1].getAttribute('href'), '#local');
  assert.equal(uses[2].getAttribute('xlink:href'), 'http://localhost/scenes/deep/more.svg#b');
});

test('links to other pages are left alone', async () => {
  const content = await rebased('<a href="page.html">x</a>');
  assert.equal(content.querySelector('a').getAttribute('href'), 'page.html');
});
