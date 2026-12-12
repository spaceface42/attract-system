import '../../programs/ascii-cursor.js';
import { bootAttractApp } from '../../os/app-kernel.js';
import { bindControls } from './controls.js';
import { element, showStandby } from './page.js';
import { scenes } from './programs.js';

// bootAttractApp configures an existing cursor, so make sure there is one
if (!document.querySelector('ascii-cursor')) {
  document.body.appendChild(document.createElement('ascii-cursor'));
}

const selected = element<HTMLSelectElement>('scene-select').value;

const app = bootAttractApp({
  scenes,
  initialScene: Object.hasOwn(scenes, selected) ? selected : 'placeholder',
  cursor: { glyphColor: '#0284c7', blendMode: 'multiply', radius: 38, maxOpacity: 0.85 },
  onAttractStateChange: (isActive, attract) => showStandby(isActive, attract.disabled)
});

bindControls(app);
