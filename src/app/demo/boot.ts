import { bootAttractApp } from '../../os/app-kernel.js';
import { createHtmlPartialScene } from '../../programs/scenes/html-partial-scene.js';
import { SlidePlayerScene } from '../../programs/scenes/slide-player-scene.js';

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
