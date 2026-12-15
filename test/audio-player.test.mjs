import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<div id="stage"></div>', { url: 'http://localhost/' });
for (const key of ['document', 'HTMLElement', 'HTMLTemplateElement']) {
  globalThis[key] = window[key];
}
globalThis.window = window;
// jsdom only accepts its own AbortSignal in addEventListener
globalThis.AbortController = window.AbortController;
// jsdom does not implement playback
window.HTMLMediaElement.prototype.pause = () => {};
window.HTMLMediaElement.prototype.load = () => {};

// Serve the real skin, so the test notices if its data attributes change
const skin = fs.readFileSync(new URL('../src/app/demo/ui/audio-player.html', import.meta.url), 'utf8');
globalThis.fetch = async () => ({ ok: true, text: async () => skin });

const { createAudioPlayer } = await import('../public/pulsar/programs/audio-player/audio-player.js');
const stage = document.getElementById('stage');
const shown = () =>
  [...stage.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => b.textContent);
const mount = async (tracks) => {
  const player = createAudioPlayer({ tracks, skinUrl: './ui/audio-player.html' });
  await player.mount(stage, new window.AbortController().signal);
  return player;
};

test('one track has no prev and next', async () => {
  const player = await mount([{ src: './a.mp3' }]);
  assert.deepEqual(shown(), ['Play', 'Stop']);
  player.unmount(stage);
  assert.equal(stage.children.length, 0);
});

test('next and prev wrap around the list', async () => {
  const player = await mount([{ src: './a.mp3', title: 'A' }, { src: './b.mp3', title: 'B' }]);
  assert.deepEqual(shown(), ['Prev', 'Play', 'Stop', 'Next']);
  const prev = stage.querySelector('[data-audio-prev]');
  const next = stage.querySelector('[data-audio-next]');
  const title = stage.querySelector('[data-audio-title]');
  next.click();
  assert.equal(title.textContent, 'B');
  next.click();
  assert.equal(title.textContent, 'A');
  prev.click();
  assert.equal(title.textContent, 'B');
  player.unmount(stage);
});

test('unmount while the skin is loading leaves the stage empty', async () => {
  const player = createAudioPlayer({
    tracks: [{ src: './a.mp3' }],
    skinUrl: './ui/audio-player.html',
    cacheSkin: false
  });
  const mounting = player.mount(stage, new window.AbortController().signal);
  player.unmount(stage);
  await mounting;
  assert.equal(stage.children.length, 0);
});
