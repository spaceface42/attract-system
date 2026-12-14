import { bootAttractApp } from '../../os/app-kernel.js';
import { createHtmlPartialScene } from '../../programs/scenes/html-partial-scene.js';
import { SlidePlayerScene } from '../../programs/scenes/slide-player-scene.js';

import { createAudioPlayer } from '../../programs/audio-player.js';
import '../../programs/html-partial.js';


const page = document.getElementById('app')!;
const box = document.getElementById('slideshow')!;

// 1. The slideshow on the page: mounted by us, not by <attract-mode>
const slideshow = new SlidePlayerScene({
  innerScene: createHtmlPartialScene('./scenes/slides.html'),
  autoplayMs: 4000
});
slideshow.mount(box, new AbortController().signal).catch((error: unknown) => {
  console.error('Slideshow failed to load', error);
  box.textContent = 'The slideshow could not be loaded.';
});

// The audio player, also on the page. Put your MP3 files in src/app/demo/audio/
const player = createAudioPlayer({
  tracks: [
    { src: './audio/track-1.mp3', title: 'Track 1' },
    { src: './audio/track-2.mp3', title: 'Track 2' }
  ]
});
player.mount(document.getElementById('player')!, new AbortController().signal)?.catch((error: unknown) => {
  console.error('Audio player failed to start', error);
});

// 2. The screensaver: a partial, shown by the kernel after 5 idle seconds
bootAttractApp({
  timeoutMs: 5000,
  scenes: { standby: createHtmlPartialScene('./scenes/standby.html') },
  initialScene: 'standby',
  pauseInStandby: [slideshow], // anything with pause() and resume()
  onAttractStateChange: (isActive) => {
    page.inert = isActive;
  }
});
