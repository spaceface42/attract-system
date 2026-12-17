import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

// Set up a global JSDOM environment before importing modules that define custom elements
const dom = new JSDOM(
  `<!DOCTYPE html>
  <html>
    <body>
      <template id="attract-mode-template">
        <div id="stage"></div>
      </template>
    </body>
  </html>`,
  { url: 'http://localhost/' }
);

const globals = [
  'window',
  'document',
  'Document',
  'Event',
  'EventTarget',
  'AbortController',
  'AbortSignal',
  'HTMLElement',
  'HTMLMediaElement',
  'HTMLIFrameElement',
  'HTMLTemplateElement',
  'HTMLDivElement',
  'CustomEvent',
  'customElements',
  'Node',
  'Element',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame'
];

for (const key of globals) {
  if (dom.window[key] !== undefined) {
    globalThis[key] = dom.window[key];
  }
}

Object.defineProperty(document, 'hidden', {
  configurable: true,
  get: () => false
});

window.matchMedia = () => ({
  matches: false,
  media: '',
  onchange: null,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {
    return false;
  }
});

const { launch } = await import('../public/pulsar/os/launcher.js');

function resetDom(html = '') {
  document.body.innerHTML = `
    <template id="attract-mode-template">
      <div id="stage"></div>
    </template>
    ${html}
  `;
}

function createScene(name = 'default') {
  return {
    name,
    mount() {},
    unmount() {}
  };
}

test('auto-creates <attract-mode> with #attract id and applies attributes', () => {
  resetDom();

  const mainScene = createScene('main');
  const { attract, cursor, setSceneByKey } = launch({
    timeoutMs: 4500,
    fadeMs: 300,
    mountTimeoutMs: 2500,
    wakeLock: true,
    ignoreMedia: true,
    scenes: { main: mainScene },
    initialScene: 'main'
  });

  assert.equal(attract.id, 'attract');
  assert.equal(document.getElementById('attract'), attract);
  assert.equal(cursor, null);
  assert.equal(attract.getAttribute('timeout'), '4500');
  assert.equal(attract.getAttribute('fade-ms'), '300');
  assert.equal(attract.getAttribute('mount-timeout'), '2500');
  assert.equal(attract.hasAttribute('wake-lock'), true);
  assert.equal(attract.hasAttribute('ignore-media'), true);
  assert.equal(setSceneByKey('missing'), false);
  assert.equal(setSceneByKey('main'), true);

  attract.remove();
});

test('throws when <attract-mode> is missing and autoCreateAttract is false', () => {
  resetDom();

  assert.throws(
    () =>
      launch({
        autoCreateAttract: false,
        scenes: { main: createScene() },
        initialScene: 'main'
      }),
    /Missing <attract-mode> element \(#attract\)/
  );
});

test('throws on unknown initialScene and ignores inherited Object.prototype keys', () => {
  resetDom('<attract-mode id="attract"></attract-mode>');

  assert.throws(
    () =>
      launch({
        scenes: { main: createScene() },
        initialScene: 'nonexistent'
      }),
    /Unknown initialScene "nonexistent"/
  );

  assert.throws(
    () =>
      launch({
        scenes: { main: createScene() },
        initialScene: 'toString'
      }),
    /Unknown initialScene "toString"/
  );

  document.getElementById('attract')?.remove();
});

test('configures <ascii-cursor> and disables it automatically while attract mode is active', async () => {
  resetDom(`
    <attract-mode id="attract"></attract-mode>
    <ascii-cursor></ascii-cursor>
  `);

  const cursorEl = document.querySelector('ascii-cursor');
  let configuredWith = null;
  cursorEl.configure = (opts) => {
    configuredWith = opts;
  };

  const { attract, cursor } = launch({
    cursor: { glyphColor: '#0284c7', radius: 42 },
    scenes: { main: createScene() },
    initialScene: 'main'
  });

  assert.equal(cursor, cursorEl);
  assert.deepEqual(configuredWith, { glyphColor: '#0284c7', radius: 42 });
  assert.equal(cursorEl.hasAttribute('disabled'), false);

  await attract.enter();
  assert.equal(cursorEl.hasAttribute('disabled'), true);

  await attract.exit();
  assert.equal(cursorEl.hasAttribute('disabled'), false);

  attract.remove();
});

test('keeps <ascii-cursor> disabled when cursor: false is passed', async () => {
  resetDom(`
    <attract-mode id="attract"></attract-mode>
    <ascii-cursor></ascii-cursor>
  `);

  const cursorEl = document.querySelector('ascii-cursor');
  let configured = false;
  cursorEl.configure = () => {
    configured = true;
  };

  const { attract } = launch({
    cursor: false,
    scenes: { main: createScene() },
    initialScene: 'main'
  });

  assert.equal(configured, false);
  assert.equal(cursorEl.hasAttribute('disabled'), true);

  await attract.enter();
  await attract.exit();
  assert.equal(cursorEl.hasAttribute('disabled'), true);

  attract.remove();
});

test('pauses/resumes pauseInStandby items with error isolation and invokes onAttractStateChange', async () => {
  resetDom('<attract-mode id="attract"></attract-mode>');

  const events = [];
  const originalError = console.error;
  console.error = () => {};

  const faultyItem = {
    pause() {
      events.push('faulty:pause');
      throw new Error('pause boom');
    },
    resume() {
      events.push('faulty:resume');
      throw new Error('resume boom');
    }
  };

  const healthyItem = {
    pause() {
      events.push('healthy:pause');
    },
    resume() {
      events.push('healthy:resume');
    }
  };

  try {
    const { attract } = launch({
      scenes: { main: createScene() },
      initialScene: 'main',
      pauseInStandby: [faultyItem, healthyItem],
      onAttractStateChange(isActive) {
        events.push(`state:${isActive}`);
      }
    });

    // Initial subscription fire (inactive)
    assert.deepEqual(events, ['faulty:resume', 'healthy:resume', 'state:false']);
    events.length = 0;

    await attract.enter();
    assert.deepEqual(events, ['faulty:pause', 'healthy:pause', 'state:true']);
    events.length = 0;

    await attract.exit();
    assert.deepEqual(events, ['faulty:resume', 'healthy:resume', 'state:false']);

    attract.remove();
  } finally {
    console.error = originalError;
  }
});
test('a cursor the page disabled itself stays disabled through attract mode', async () => {
  resetDom(`
    <attract-mode id="attract"></attract-mode>
    <ascii-cursor disabled></ascii-cursor>
  `);

  const cursorEl = document.querySelector('ascii-cursor');
  const { attract } = launch({
    scenes: { main: createScene() },
    initialScene: 'main'
  });

  assert.equal(cursorEl.hasAttribute('disabled'), true, 'not removed at launch');
  await attract.enter();
  assert.equal(cursorEl.hasAttribute('disabled'), true);
  await attract.exit();
  assert.equal(cursorEl.hasAttribute('disabled'), true, 'not enabled after attract mode');

  attract.remove();
});
