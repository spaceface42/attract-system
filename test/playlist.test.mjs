import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<body></body>');
for (const key of ['window', 'document', 'HTMLElement', 'DOMException', 'AbortController']) {
  globalThis[key] = dom.window[key];
}

const { PlaylistScene } = await import('../public/pulsar/programs/scenes/playlist-scene.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const scene = (name, mountMs, log) => ({
  async mount(stage) {
    await wait(mountMs); // ignores the signal on purpose
    stage.append(name);
    log.push(`mount ${name}`);
  },
  unmount(stage) {
    log.push(`unmount ${name}`);
    stage.replaceChildren();
  },
});

test('a step that is cancelled cannot clear the scene that replaced it', async () => {
  const log = [];
  const playlist = new PlaylistScene({
    items: [
      { scene: scene('A', 30, log), durationMs: 100000 },
      { scene: scene('B', 5, log), durationMs: 100000 },
    ],
  });
  const stage = document.createElement('div');
  const controller = new AbortController();

  const first = playlist.mount(stage, controller.signal);
  await wait(5);
  const jump = playlist.goTo(1);
  await Promise.all([first, jump]);
  await wait(60);

  assert.equal(stage.textContent, 'B');
  assert.equal(playlist.index, 1);
  assert.equal(playlist.isTransitioning, false);
  assert.deepEqual(log, ['mount A', 'unmount A', 'mount B']);

  playlist.unmount(stage);
  controller.abort();
});

test('rapid jumps end on the last request', async () => {
  const log = [];
  const playlist = new PlaylistScene({
    items: ['A', 'B', 'C'].map((name) => ({ scene: scene(name, 5, log), durationMs: 100000 })),
  });
  const stage = document.createElement('div');
  const controller = new AbortController();

  await playlist.mount(stage, controller.signal);
  await Promise.all([playlist.goTo(1), playlist.goTo(2), playlist.goTo(0), playlist.goTo(2)]);
  await wait(30);

  assert.equal(stage.textContent, 'C');
  assert.equal(playlist.index, 2);
  playlist.unmount(stage);
  controller.abort();
});

test('unmounting during a step leaves nothing behind and throws nothing', async () => {
  const log = [];
  const playlist = new PlaylistScene({
    items: [{ scene: scene('A', 20, log), durationMs: 100000 }],
  });
  const stage = document.createElement('div');
  const controller = new AbortController();

  const mounting = playlist.mount(stage, controller.signal);
  await wait(5);
  playlist.unmount(stage);
  controller.abort();
  await mounting;
  await wait(40);

  assert.equal(stage.textContent, '');
  assert.equal(playlist.activeScene, null);
});

test('a timed-out step explicitly unmounts the child scene', async () => {
  let unmounts = 0;
  const playlist = new PlaylistScene({
    stepTimeoutMs: 10,
    items: [
      { scene: scene('A', 5, []), durationMs: 100000 },
      {
        scene: {
          mount: () => new Promise(() => {}),
          unmount(stage) {
            unmounts += 1;
            stage.replaceChildren();
          },
        },
      },
    ],
  });
  const stage = document.createElement('div');
  const controller = new AbortController();
  let stepError;

  await playlist.mount(stage, controller.signal);
  await playlist.goTo(1).catch((error) => {
    stepError = error;
  });

  assert.match(stepError.message, /timed out/i);
  assert.equal(unmounts, 1);
  assert.equal(stage.textContent, '');

  playlist.unmount(stage);
  controller.abort();
});
