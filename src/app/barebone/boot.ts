import { bootAttractApp } from '../../os/app-kernel.js';
import { createHtmlPartialScene } from '../../programs/scenes/html-partial-scene.js';

const page = document.getElementById('app');

bootAttractApp({
  timeoutMs: 5000,
  scenes: { standby: createHtmlPartialScene('./scenes/standby.html') },
  initialScene: 'standby',
  onAttractStateChange: (isActive) => {
    if (page) page.inert = isActive;
  }
});
