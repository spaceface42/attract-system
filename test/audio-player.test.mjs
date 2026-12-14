import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<div id="stage"></div>', { url: 'http://localhost/' });
globalThis.document = window.document;
// jsdom only accepts its own AbortSignal in addEventListener
globalThis.AbortController = window.AbortController;
// jsdom does not implement playback
window.HTMLMediaElement.prototype.pause = () => {};
window.HTMLMediaElement.prototype.load = () => {};

const { createAudioPlayer } = await import('../public/dist/programs/audio-player.js');
const stage = document.getElementById('stage');
const labels = () => [...stage.querySelectorAll('button')].map((b) => b.textContent);
const mount = async (tracks) => {
  const player = createAudioPlayer({ tracks });
  await player.mount(stage, new window.AbortController().signal);
  return player;
};

test('one track has no prev and next', async () => {
  const player = await mount([{ src: './a.mp3' }]);
  assert.deepEqual(labels(), ['Play', 'Stop']);
  player.unmount(stage);
  assert.equal(stage.children.length, 0);
});

test('next and prev wrap around the list', async () => {
  const player = await mount([{ src: './a.mp3', title: 'A' }, { src: './b.mp3', title: 'B' }]);
  assert.deepEqual(labels(), ['Prev', 'Play', 'Stop', 'Next']);
  const [prev, , , next] = stage.querySelectorAll('button');
  const title = stage.querySelector('p');
  next.click();
  assert.equal(title.textContent, 'B');
  next.click();
  assert.equal(title.textContent, 'A');
  prev.click();
  assert.equal(title.textContent, 'B');
  player.unmount(stage);
});
