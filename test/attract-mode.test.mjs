import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<body></body>', { pretendToBeVisual: true });
for (const key of [
  'window',
  'document',
  'HTMLElement',
  'customElements',
  'CustomEvent',
  'Event',
  'EventTarget',
  'Node',
  'Element',
  'HTMLTemplateElement',
  'HTMLDivElement',
  'HTMLMediaElement',
  'HTMLIFrameElement',
  'Document',
  'ShadowRoot',
  'DOMException',
  'AbortController',
  'AbortSignal',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]) {
  if (dom.window[key] !== undefined) {
    globalThis[key] = dom.window[key];
  }
}

Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
});

window.matchMedia = (query = '') => ({
  matches: false,
  media: query,
  onchange: null,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {
    return false;
  },
});

await import('../public/pulsar/os/attract-mode.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const scene = (name, log = []) => ({
  async mount(stage, signal) {
    await wait(20);
    if (signal.aborted) return; // scene contract: add nothing after abort
    stage.append(name);
    log.push(`mount ${name}`);
  },
  unmount() {
    log.push(`unmount ${name}`);
  },
});

function setup(t) {
  const el = document.createElement('attract-mode');
  el.setAttribute('timeout', '100000');
  el.setAttribute('fade-ms', '10');
  const events = [];
  for (const type of ['start', 'stop', 'error']) {
    el.addEventListener(`attract:${type}`, () => events.push(type));
  }
  document.body.append(el);
  t.after(() => {
    if (el.isConnected) el.remove();
  });
  const text = () => el.shadowRoot?.getElementById('stage')?.textContent ?? '';
  return { el, events, text };
}

test('missing attributes use the defaults', () => {
  const el = document.createElement('attract-mode');
  assert.deepEqual([el.timeout, el.fadeMs, el.mountTimeout], [10000, 600, 5000]);
});

test('enter shows the scene, exit unmounts it after the fade', async (t) => {
  const { el, events } = setup(t);
  const log = [];
  el.setScene(scene('A', log));
  await el.enter();
  assert.equal(el.state, 'active');
  const leaving = el.exit();
  assert.equal(el.state, 'exiting');
  await leaving; // resolves once the fade is over
  assert.equal(el.state, 'idle');
  assert.deepEqual(events, ['start', 'stop']);
  assert.deepEqual(log, ['mount A', 'unmount A']);
});

test('setScene during mount shows the new scene', async (t) => {
  const { el, events, text } = setup(t);
  el.setScene(scene('A'));
  const entered = el.enter();
  await wait(5);
  el.setScene(scene('B'));
  await entered;
  await wait(40);
  assert.equal(el.state, 'active');
  assert.ok(el.classList.contains('active'));
  assert.equal(text(), 'B');
  assert.deepEqual(events, ['start']);
});

test('exit during mount never shows', async (t) => {
  const { el, events } = setup(t);
  el.setScene(scene('A'));
  const entered = el.enter();
  await el.exit();
  await entered;
  await wait(50);
  assert.equal(el.state, 'idle');
  assert.deepEqual(events, [], 'no start was announced, so no stop either');
});

test('a broken scene leaves attract mode, and the listener can replace it', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { el, events, text } = setup(t);
  el.addEventListener('attract:error', () => el.setScene(scene('B')));
  el.setScene({
    mount() {
      throw new Error('crash');
    },
    unmount() {},
  });
  await el.enter();
  assert.equal(el.state, 'idle');
  assert.deepEqual(events, ['error'], 'the scene never started, so there is no stop');
  await el.enter();
  assert.equal(text(), 'B');
});

test('removing the element cleans up', async (t) => {
  const { el, events } = setup(t);
  const log = [];
  el.setScene(scene('A', log));
  await el.enter();
  el.remove();
  assert.equal(el.state, 'disconnected');
  assert.deepEqual(events, ['start', 'stop']);
  assert.ok(log.includes('unmount A'));
});

test('key press closes attract mode', async (t) => {
  const { el } = setup(t);
  el.setScene(scene('A'));
  await el.enter();
  window.dispatchEvent(new window.Event('keydown'));
  assert.equal(el.state, 'exiting');
});

test('hiding the tab closes attract mode', async (t) => {
  const { el } = setup(t);
  el.setScene(scene('A'));
  await el.enter();
  let hidden = true;
  Object.defineProperty(document, 'hidden', {
    get: () => hidden,
    configurable: true,
  });
  t.after(() => {
    hidden = false;
  });
  document.dispatchEvent(new window.Event('visibilitychange'));
  assert.equal(el.state, 'exiting');
});

test('playing media blocks attract mode unless ignored', async (t) => {
  const video = document.createElement('video');
  Object.defineProperty(video, 'paused', { value: false, configurable: true });
  document.body.append(video);
  t.after(() => video.remove());
  const { el } = setup(t);
  el.setScene(scene('A'));
  await el.enter();
  assert.equal(el.state, 'idle');
  el.setAttribute('ignore-media', '');
  await el.enter();
  assert.equal(el.state, 'active');
});

test('the screen wake lock is opt-in', async (t) => {
  let requests = 0;
  Object.defineProperty(navigator, 'wakeLock', {
    value: {
      request: async () => {
        requests += 1;
        return { release: async () => {} };
      },
    },
    configurable: true,
  });
  t.after(() => {
    delete navigator.wakeLock;
  });
  const { el } = setup(t);
  el.setScene(scene('A'));
  await el.enter();
  assert.equal(requests, 0);
  await el.exit();
  await wait(120);
  assert.equal(el.state, 'idle');
  el.setAttribute('wake-lock', '');
  await el.enter();
  assert.equal(requests, 1);
});

test('attract:start waits for a pending wake lock so wakeLockAcquired is accurate', async (t) => {
  let released = 0;
  Object.defineProperty(navigator, 'wakeLock', {
    value: {
      request: async () => {
        await wait(20);
        return {
          release: async () => {
            released += 1;
          },
        };
      },
    },
    configurable: true,
  });
  t.after(() => {
    delete navigator.wakeLock;
  });

  const { el } = setup(t);
  el.setAttribute('wake-lock', '');
  el.setScene({ mount() {}, unmount() {} }); // instant scene

  const results = [];
  el.addEventListener('attract:start', (e) => {
    results.push(e.detail.wakeLockAcquired);
  });

  // First entry
  await el.enter();
  assert.deepEqual(results, [true]);
  await el.exit();
  await wait(120);
  assert.equal(released, 1);

  // Second entry
  await el.enter();
  assert.deepEqual(results, [true, true]);
  await el.exit();
  await wait(120);
  assert.equal(released, 2);
});

test('a failure on a timed playlist change closes attract mode', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { PlaylistScene } = await import('../public/pulsar/programs/scenes/playlist-scene.js');
  const { el, events } = setup(t);
  el.setScene(
    new PlaylistScene({
      items: [
        { scene: scene('A'), durationMs: 10 },
        {
          scene: {
            mount() {
              throw new Error('crash');
            },
            unmount() {},
          },
        },
      ],
    })
  );
  await el.enter();
  await wait(220);
  assert.equal(el.state, 'idle');
  assert.deepEqual(events, ['start', 'stop', 'error']);
});

test('a partial skips broken images', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { createInlineTemplateScene } = await import(
    '../public/pulsar/programs/scenes/html-partial-scene.js'
  );
  const origComplete = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, 'complete');
  const origDecode = window.HTMLImageElement.prototype.decode;
  Object.defineProperty(window.HTMLImageElement.prototype, 'complete', {
    get: () => true,
    configurable: true,
  });
  window.HTMLImageElement.prototype.decode = function () {
    return this.src.includes('bad')
      ? Promise.reject(new Error('broken'))
      : Promise.resolve();
  };
  t.after(() => {
    if (origComplete) {
      Object.defineProperty(window.HTMLImageElement.prototype, 'complete', origComplete);
    }
    window.HTMLImageElement.prototype.decode = origDecode;
  });

  const template = document.createElement('template');
  template.id = 'pics';
  template.innerHTML = '<img src="https://x.test/ok.png"><img src="https://x.test/bad.png">';
  document.body.append(template);
  t.after(() => template.remove());

  const { el } = setup(t);
  el.setScene(createInlineTemplateScene('pics'));
  await el.enter();
  assert.equal(el.state, 'active');
  assert.equal(el.shadowRoot.querySelectorAll('#stage img').length, 1);
});

test('a hung scene on a timed playlist change closes attract mode', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { PlaylistScene } = await import('../public/pulsar/programs/scenes/playlist-scene.js');
  const { el, events } = setup(t);
  el.setScene(
    new PlaylistScene({
      stepTimeoutMs: 20,
      items: [
        { scene: scene('A'), durationMs: 10 },
        {
          scene: {
            mount: () => new Promise(() => {}),
            unmount() {},
          },
        },
      ],
    })
  );
  await el.enter();
  await wait(220);
  assert.equal(el.state, 'idle');
  assert.deepEqual(events, ['start', 'stop', 'error']);
});

test('a page slideshow pauses during standby and continues after it', async (t) => {
  const { launch } = await import('../public/pulsar/os/launcher.js');
  const { SlidePlayerScene } = await import(
    '../public/pulsar/programs/scenes/slide-player-scene.js'
  );
  const box = document.createElement('div');
  document.body.append(box);
  const player = new SlidePlayerScene({
    autoplayMs: 200,
    innerScene: {
      mount(stage) {
        stage.innerHTML =
          '<p data-slideplayer-slide>1</p><p data-slideplayer-slide hidden>2</p>';
      },
      unmount() {},
    },
  });
  await player.mount(box, new AbortController().signal);
  const shown = () => box.querySelector('p:not([hidden])')?.textContent;

  const { attract } = launch({
    timeoutMs: 100000,
    fadeMs: 1,
    attractSelector: '#pausing',
    scenes: { s: scene('S') },
    initialScene: 's',
    pauseInStandby: [player],
  });
  t.after(() => {
    attract.remove();
    player.unmount(box);
    box.remove();
  });

  await attract.enter();
  await wait(320);
  assert.equal(shown(), '1');
  await attract.exit();
  // Resuming gives the slide the time it had left, so it advances soon after
  const deadline = performance.now() + 1000;
  while (shown() !== '2' && performance.now() < deadline) await wait(10);
  assert.equal(shown(), '2');
});
test('a scene that keeps failing is not retried forever', async (t) => {
  t.mock.method(console, 'error', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const { el } = setup(t);
  let attempts = 0;
  el.setScene({
    mount() {
      attempts += 1;
      throw new Error('404');
    },
    unmount() {},
  });
  el.setAttribute('timeout', '15');
  await wait(400);
  assert.equal(attempts, 3);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(el.state, 'idle');

  // A new scene lifts the pause and the idle timer runs again
  el.setScene(scene('B'));
  await wait(120);
  assert.equal(el.state, 'active');
});

test('a successful show resets the failure count', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const { el } = setup(t);
  let attempts = 0;
  el.setScene({
    mount() {
      attempts += 1;
      if (attempts % 3 !== 0) throw new Error('flaky');
    },
    unmount() {},
  });
  await el.enter();
  await el.enter();
  await el.enter(); // third attempt succeeds
  assert.equal(el.state, 'active');
  el.exit();
  await wait(60);
  await el.enter();
  await el.enter();
  assert.equal(attempts, 5); // the earlier failures no longer count
  el.setAttribute('timeout', '15');
  await wait(60);
  assert.equal(el.state, 'active');
});

test('signal.value follows attract:start and attract:stop, not the mounting phase', async (t) => {
  const { el } = setup(t);
  el.setScene(scene('A'));
  const seen = [];
  const unsubscribe = el.signal.subscribe((value) => seen.push(value));
  assert.deepEqual(seen, [false]);

  const entered = el.enter();
  assert.equal(el.state, 'mounting');
  assert.equal(el.signal.value, false, 'still mounting: nothing was announced yet');
  await entered;
  assert.equal(el.signal.value, true);
  await el.exit();
  assert.equal(el.signal.value, false);
  assert.deepEqual(seen, [false, true, false]);
  unsubscribe();
});

test('exit() resolves when the fade is over, and when enter() overtakes it', async (t) => {
  const { el } = setup(t);
  el.setScene(scene('A'));
  await el.enter();

  const leaving = el.exit();
  assert.equal(el.state, 'exiting');
  const entering = el.enter(); // during the fade
  await Promise.all([leaving, entering]);
  assert.equal(el.state, 'active');

  await el.exit();
  assert.equal(el.state, 'idle');
  await el.exit(); // already idle: resolves at once
});

test('a wake lock that never settles does not keep the scene from showing', async (t) => {
  Object.defineProperty(navigator, 'wakeLock', {
    value: { request: () => new Promise(() => {}) },
    configurable: true,
  });
  t.after(() => {
    delete navigator.wakeLock;
  });

  const { el } = setup(t);
  el.setAttribute('wake-lock', '');
  el.setAttribute('mount-timeout', '40'); // bounds the wait for the lock too
  el.setScene(scene('A'));
  const results = [];
  el.addEventListener('attract:start', (e) => results.push(e.detail.wakeLockAcquired));

  const started = performance.now();
  await el.enter();
  assert.equal(el.state, 'active');
  assert.deepEqual(results, [false]);
  assert.ok(performance.now() - started < 400);
});

test('attract:error names class scenes and leaves plain-object scenes unnamed', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const { el } = setup(t);
  const names = [];
  el.addEventListener('attract:error', (e) => names.push(e.detail.sceneName));

  class BrokenScene {
    mount() {
      throw new Error('x');
    }
    unmount() {}
  }
  el.setScene(new BrokenScene());
  await el.enter();
  el.setScene({
    mount() {
      throw new Error('y');
    },
    unmount() {},
  });
  await el.enter();
  assert.deepEqual(names, ['BrokenScene', null]);
});

test('attract:error handles scenes without a prototype', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { el } = setup(t);
  const names = [];
  el.addEventListener('attract:error', (e) => names.push(e.detail.sceneName));
  el.setScene(
    Object.assign(Object.create(null), {
      mount() {
        throw new Error('x');
      },
      unmount() {},
    })
  );
  await el.enter();
  assert.deepEqual(names, [null]);
});
