import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<body></body>', { pretendToBeVisual: true });
for (const key of ['window', 'document', 'Document', 'ShadowRoot', 'Element', 'HTMLMediaElement', 'HTMLIFrameElement', 'CustomEvent', 'Event', 'AbortController']) {
  globalThis[key] = dom.window[key];
}

const { watchMedia } = await import('../public/pulsar/drivers/media.js');

function playingAudio(parent) {
  const audio = document.createElement('audio');
  Object.defineProperty(audio, 'paused', { value: false, configurable: true });
  parent.append(audio);
  return audio;
}

test('media playing in the page is tracked', () => {
  const controller = new AbortController();
  const media = watchMedia(document, controller.signal, () => {});
  const audio = playingAudio(document.body);
  audio.dispatchEvent(new Event('play'));
  assert.equal(media.mediaPlaying, true);
  audio.remove();
  controller.abort();
});

test('media inside the shadow root of an <html-partial shadow> is tracked too', () => {
  const controller = new AbortController();
  let changes = 0;
  const media = watchMedia(document, controller.signal, () => (changes += 1));

  const host = document.createElement('div');
  document.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const audio = playingAudio(shadow);

  // The play event never leaves the shadow root, so before the partial loads nothing is seen
  audio.dispatchEvent(new Event('play'));
  assert.equal(media.mediaPlaying, false);

  // After the partial has loaded the root is tracked
  host.dispatchEvent(new CustomEvent('partial:load', { bubbles: true }));
  assert.equal(media.mediaPlaying, true, 'already playing media is picked up');

  Object.defineProperty(audio, 'paused', { value: true, configurable: true });
  audio.dispatchEvent(new Event('pause'));
  assert.equal(media.mediaPlaying, false);

  Object.defineProperty(audio, 'paused', { value: false, configurable: true });
  audio.dispatchEvent(new Event('play'));
  assert.equal(media.mediaPlaying, true);
  assert.ok(changes >= 3);
  controller.abort();
});
