import { bootAttractApp } from '../../os/app-kernel.js';
import { FloatingImagesScene } from '../../programs/scenes/floating-images-scene.js';
import { createHtmlPartialScene } from '../../programs/scenes/html-partial-scene.js';

const appRoot = document.getElementById('app');

const { attract } = bootAttractApp({
  timeoutMs: 5000,
  scenes: {
    floatingImages: new FloatingImagesScene({
      innerScene: createHtmlPartialScene('./scenes/screensaver/floatingimages.html'),
    }),
  },
  initialScene: 'floatingImages',
  onAttractStateChange: (isActive) => {
    if (appRoot) appRoot.inert = isActive;
  },
});

document.getElementById('enter-btn')?.addEventListener('click', (event) => {
  event.stopPropagation();
  window.setTimeout(() => {
    void attract.enter().catch((err) => console.error('Failed to enter attract mode', err));
  }, 60);
});