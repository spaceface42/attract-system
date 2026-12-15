// boot demo
// 

console.log('boot spaceface');

import { launch } from '../../os/launcher.js';
import { createHtmlPartialScene } from '../../programs/scenes/html-partial-scene.js';
import { FloatingImagesScene } from '../../programs/scenes/floating-images-scene.js';
import '../../programs/html-partial.js';

const appPage = document.getElementById('app') as HTMLElement | null;

const lifecycle = new AbortController();
window.addEventListener('pagehide', () => lifecycle.abort(), { once: true });

const floatingImagesScene = new FloatingImagesScene({
  innerScene: createHtmlPartialScene('./scenes/screensaver/floating-images.html'),
  baseSpeed: 46,
  initialDistribution: 'gaussian',
});

launch({
  timeoutMs: 5000,
  ignoreMedia: true,
  scenes: {
    floatingImages: floatingImagesScene,
  },
  initialScene: 'floatingImages',
  onAttractStateChange: (isActive: boolean) => {
    if (appPage) appPage.inert = isActive;
  },
});