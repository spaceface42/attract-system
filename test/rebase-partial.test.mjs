import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { rebasePartialHtml, rebaseSrcset } from '../bin/rebase-partial.mjs';

const dom = new JSDOM('<body></body>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'HTMLTemplateElement', 'DOMException', 'AbortController']) {
  globalThis[key] = dom.window[key];
}
const { loadPartialHtml } = await import('../public/pulsar/os/partial-loader.js');

const PARTIAL = [
  '<a href="page.html">link</a>',
  '<img src="i.png" srcset="a.png 1x, ../b.png 2x, data:image/png;base64,AAAA 3x">',
  '<video poster="p.jpg" data-src="v.mp4"></video>',
  '<link rel="stylesheet" href="s.css"><link rel="icon" href="icon.png">',
  '<svg><image href="pic.png"/><use href="icons.svg#a"/><use href="#local"/><use xlink:href="more.svg#b"/></svg>',
  '<style>@import "base.css"; .a { background: url(\'x.svg\') } .b { background: url(data:image/gif;base64,R0lG) }</style>',
  '<div style="background: url(y.png)"></div>',
  '<img src="/root.png"><img src="https://cdn.example/x.png">',
].join('\n');

const RELATIVE_TO = 'scenes/deep/p.html';

/** Every URL-bearing attribute and style, in document order */
function urls(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const found = [];
  for (const el of tpl.content.querySelectorAll('*')) {
    for (const attr of ['src', 'srcset', 'poster', 'data-src', 'href', 'xlink:href', 'style']) {
      if (el.hasAttribute(attr)) found.push(`${el.localName}[${attr}]=${el.getAttribute(attr)}`);
    }
    if (el.localName === 'style') found.push(`style-text=${el.textContent}`);
  }
  return found.map((entry) => entry.replaceAll('http://localhost/', './').replace(/url\((['"]?)\.\/\.\//g, 'url($1./'));
}

test('the build-time rebase matches the runtime loader', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, text: async () => PARTIAL });
  let runtime;
  try {
    runtime = await loadPartialHtml('./scenes/deep/p.html', { cache: false });
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(urls(rebasePartialHtml(PARTIAL, RELATIVE_TO)), urls(runtime));
});

test('build-time rebase leaves links alone and rebases the rest', () => {
  const out = rebasePartialHtml(PARTIAL, RELATIVE_TO);
  assert.match(out, /<a href="page\.html">/);
  assert.match(out, /src="\.\/scenes\/deep\/i\.png"/);
  assert.match(out, /srcset="\.\/scenes\/deep\/a\.png 1x, \.\/scenes\/b\.png 2x, data:image\/png;base64,AAAA 3x"/);
  assert.match(out, /rel="stylesheet" href="\.\/scenes\/deep\/s\.css"/);
  assert.match(out, /rel="icon" href="icon\.png"/);
  assert.match(out, /<image href="\.\/scenes\/deep\/pic\.png"/);
  assert.match(out, /<use href="\.\/scenes\/deep\/icons\.svg#a"/);
  assert.match(out, /<use href="#local"/);
  assert.match(out, /<use xlink:href="\.\/scenes\/deep\/more\.svg#b"/);
  assert.match(out, /@import "\.\/scenes\/deep\/base\.css"/);
  assert.match(out, /url\('\.\/scenes\/deep\/x\.svg'\)/);
  assert.match(out, /url\(data:image\/gif;base64,R0lG\)/);
  assert.match(out, /style="background: url\(\.\/scenes\/deep\/y\.png\)"/);
  assert.match(out, /src="\/root\.png"/);
});

test('a partial at the root is returned as it is', () => {
  assert.equal(rebasePartialHtml('<img src="a.png">', 'p.html'), '<img src="a.png">');
});

test('rebaseSrcset keeps descriptors and handles trailing commas', () => {
  const up = (url) => `X/${url}`;
  assert.equal(rebaseSrcset('a.png, b.png 2x', up), 'X/a.png, X/b.png 2x');
  // A comma only separates candidates when whitespace follows it
  assert.equal(rebaseSrcset('a.png,b.png 2x', up), 'X/a.png,b.png 2x');
  assert.equal(rebaseSrcset('a.png 1x,b.png 2x', up), 'X/a.png 1x, X/b.png 2x');
  assert.equal(rebaseSrcset('', up), '');
});
