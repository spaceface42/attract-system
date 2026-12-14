import { launch } from '../../os/launcher.js';
import { createHtmlPartialScene } from '../../programs/scenes/html-partial-scene.js';

const page = document.getElementById('app');

launch({
  timeoutMs: 5000,
  scenes: { standby: createHtmlPartialScene('./scenes/standby.html') },
  initialScene: 'standby',
  onAttractStateChange: (isActive) => {
    if (page) page.inert = isActive;
  }
});
