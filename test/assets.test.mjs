import test from 'node:test';
import assert from 'node:assert/strict';
// Adjust to '../public/pulsar/os/assets.js' if your assets.ts lives in src/os/
import { loadImage, loadImages, loadJson } from '../public/pulsar/os/assets.js';

function createMockImageClass({ failSrcs = new Set(), decodeError = null, asyncLoad = true } = {}) {
  return class MockImage {
    constructor() {
      this._src = '';
      this.onload = null;
      this.onerror = null;
      this.decodeCalled = false;
    }

    get src() {
      return this._src;
    }

    set src(value) {
      this._src = value;
      if (!value) return;

      const trigger = () => {
        if (!this._src) return; // Aborted before load completed
        if (failSrcs.has(value)) {
          this.onerror?.();
        } else {
          this.onload?.();
        }
      };

      if (asyncLoad) {
        setTimeout(trigger, 10);
      } else {
        queueMicrotask(trigger);
      }
    }

    async decode() {
      this.decodeCalled = true;
      if (decodeError) throw decodeError;
    }
  };
}

test('loadImage resolves with the decoded HTMLImageElement on success', async () => {
  const OriginalImage = globalThis.Image;
  globalThis.Image = createMockImageClass();

  try {
    const img = await loadImage('/assets/hero.png');
    assert.equal(img.src, '/assets/hero.png');
    assert.equal(img.decodeCalled, true);
  } finally {
    globalThis.Image = OriginalImage;
  }
});

test('loadImage rejects with Error when image fails to load', async () => {
  const OriginalImage = globalThis.Image;
  globalThis.Image = createMockImageClass({ failSrcs: new Set(['/assets/missing.png']) });

  try {
    await assert.rejects(
      () => loadImage('/assets/missing.png'),
      /Failed to load image: \/assets\/missing\.png/
    );
  } finally {
    globalThis.Image = OriginalImage;
  }
});

test('loadImage rejects immediately if AbortSignal is already aborted or aborts mid-load', async () => {
  const OriginalImage = globalThis.Image;
  globalThis.Image = createMockImageClass({ asyncLoad: true });

  try {
    // 1. Pre-aborted signal
    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      () => loadImage('/assets/a.png', preAborted.signal),
      (err) => err instanceof DOMException && err.name === 'AbortError'
    );

    // 2. Aborted mid-flight
    const controller = new AbortController();
    const promise = loadImage('/assets/b.png', controller.signal);
    controller.abort();

    await assert.rejects(
      () => promise,
      (err) => err instanceof DOMException && err.name === 'AbortError'
    );
  } finally {
    globalThis.Image = OriginalImage;
  }
});

test('loadImages loads valid images in parallel and skips broken URLs', async () => {
  const OriginalImage = globalThis.Image;
  const OriginalWarn = console.warn;
  const warnings = [];

  globalThis.Image = createMockImageClass({ failSrcs: new Set(['/bad.png']) });
  console.warn = (...args) => warnings.push(args);

  try {
    const imgs = await loadImages(['/ok-1.png', '/bad.png', '/ok-2.png']);
    assert.equal(imgs.length, 2);
    assert.deepEqual(
      imgs.map((img) => img.src),
      ['/ok-1.png', '/ok-2.png']
    );
    assert.equal(warnings.length, 1);
  } finally {
    globalThis.Image = OriginalImage;
    console.warn = OriginalWarn;
  }
});

test('loadImages rethrows AbortError instead of swallowing cancellation', async () => {
  const OriginalImage = globalThis.Image;
  globalThis.Image = createMockImageClass({ asyncLoad: true });

  try {
    const controller = new AbortController();
    const promise = loadImages(['/one.png', '/two.png'], controller.signal);
    controller.abort();

    await assert.rejects(
      () => promise,
      (err) => err instanceof DOMException && err.name === 'AbortError'
    );
  } finally {
    globalThis.Image = OriginalImage;
  }
});

test('loadJson parses JSON on HTTP 200 and throws on HTTP error status', async () => {
  const OriginalFetch = globalThis.fetch;

  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, '/data/slides.json');
      assert.equal(init.credentials, 'same-origin');
      assert.equal(init.headers.Accept, 'application/json');

      return {
        ok: true,
        status: 200,
        json: async () => ({ slides: ['a.jpg', 'b.jpg'] })
      };
    };

    const data = await loadJson('/data/slides.json');
    assert.deepEqual(data, { slides: ['a.jpg', 'b.jpg'] });

    // Non-2xx status throws
    globalThis.fetch = async () => ({
      ok: false,
      status: 404,
      json: async () => ({})
    });

    await assert.rejects(
      () => loadJson('/data/missing.json'),
      /Failed to fetch JSON \(404\): \/data\/missing\.json/
    );
  } finally {
    globalThis.fetch = OriginalFetch;
  }
});
test('loadImage still resolves when decode() fails after a successful load', async () => {
  const OriginalImage = globalThis.Image;
  globalThis.Image = createMockImageClass({ decodeError: new Error('EncodingError') });

  try {
    const img = await loadImage('/assets/no-size.svg');
    assert.equal(img.src, '/assets/no-size.svg');
    assert.equal(img.decodeCalled, true);
  } finally {
    globalThis.Image = OriginalImage;
  }
});
