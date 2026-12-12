import '../../os/attract-mode.js';
import '../../programs/ascii-cursor.js';
import { AttractModeElement, AttractScene, loadImage } from '../../os/attract-mode.js';
import type { AsciiCursor } from '../../programs/ascii-cursor.js';
import { DebugScene } from '../../programs/debug-scene.js';
import { FloatingImagesScene } from '../../programs/floating-images-scene.js';
import {
  createHtmlPartialScene,
  createInlineTemplateScene
} from '../../programs/html-partial-scene.js';
import { SlideshowScene } from '../../programs/slideshow-scene.js';
// import { PlaylistScene } from '../../programs/playlist-scene.js';

const app = document.getElementById('app') as HTMLElement;
const sceneSelect = document.getElementById('scene-select') as HTMLSelectElement;
const statusText = document.getElementById('status') as HTMLElement;
const signalBadge = document.getElementById('signal-badge') as HTMLElement;
const wakeLockBadge = document.getElementById('wakelock-badge') as HTMLElement;
const tabBadge = document.getElementById('tab-badge') as HTMLElement;

const enterBtn = document.getElementById('enter-btn') as HTMLButtonElement;
const abortTestBtn = document.getElementById('abort-test-btn') as HTMLButtonElement;
const errorTestBtn = document.getElementById('error-test-btn') as HTMLButtonElement;
const disableToggle = document.getElementById('disable-toggle') as HTMLInputElement;

// Resolve existing <attract-mode> or create and append one if missing
const attract: AttractModeElement = (() => {
  const existing = document.getElementById('attract') as AttractModeElement | null;
  if (existing) return existing;

  const created = document.createElement('attract-mode');
  created.id = 'attract';
  created.setAttribute('timeout', '5000');
  created.setAttribute('fade-ms', '600');
  created.setAttribute('mount-timeout', '5000');
  document.body.appendChild(created);
  return created;
})();

// Resolve existing <ascii-cursor> or create and append one if missing
const cursor: AsciiCursor = (() => {
  const existing = document.querySelector<AsciiCursor>('ascii-cursor');
  if (existing) return existing;

  const created = document.createElement('ascii-cursor') as AsciiCursor;
  document.body.appendChild(created);
  return created;
})();

cursor.configure({
  glyphColor: '#0284c7',
  blendMode: 'multiply',
  radius: 38,
  maxOpacity: 0.85
});

// 1. Debug scene plugin
const debugScene = new DebugScene({
  title: 'ATTRACT STAGE READY',
  accentColor: '#0284c7',
  showGrid: true
});

// 2. Floating images scene
const floatingImagesScene = new FloatingImagesScene({
  innerScene: createHtmlPartialScene('./scenes/floating-images.html'),
  baseSpeed: 46,
  initialDistribution: 'random'
  // repulsionPadding: 48,
  // repulsionStrength: 999
});

// 3. TypeScript WAAPI Slideshow scene
const slideshowScene = new SlideshowScene({
  intervalMs: 5000,
  fadeMs: 1200,
  images: [
    'https://picsum.photos/id/1015/1920/1080',
    'https://picsum.photos/id/1018/1920/1080',
    'https://picsum.photos/id/1036/1920/1080'
  ]
});

// 4. Async single-image scene
const asyncImageScene: AttractScene = {
  async mount(stage, signal) {
    statusText.textContent = 'Status: Downloading & decoding async image...';
    const url = `https://picsum.photos/id/1015/1920/1080?t=${Date.now()}`;
    const img = await loadImage(url, signal);

    img.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block;';
    stage.appendChild(img);
  },
  unmount(stage) {
    stage.replaceChildren();
  }
};

/*
const playlistScene = new PlaylistScene({
  defaultDurationMs: 12000,
  loop: true,
  items: [
    { scene: floatingImagesScene, durationMs: 15000 },
    { scene: slideshowScene, durationMs: 15000 },
    { scene: debugScene, durationMs: 8000 }
  ]
});
*/

// 5. Inline <template> & External HTML partials
const inlineTemplateScene = createInlineTemplateScene('welcome-template');
const welcomePartialScene = createHtmlPartialScene('./scenes/welcome.html');
const slideshowPartialScene = createHtmlPartialScene('./scenes/slideshow.html');

const scenes: Record<string, AttractScene> = {
  placeholder: debugScene,
  floating: floatingImagesScene,
  slideshow: slideshowScene,
  slideshowPartial: slideshowPartialScene,
  asyncImage: asyncImageScene,
  inlineTemplate: inlineTemplateScene,
  externalPartial: welcomePartialScene
};

attract.setScene(scenes[sceneSelect.value] ?? scenes.placeholder);

sceneSelect.addEventListener('change', () => {
  attract.setScene(scenes[sceneSelect.value] ?? null);
});

// Main-page animation loop controlled via attract.signal.subscribe()
const box = document.getElementById('bouncing-box') as HTMLElement;
let x = 0;
let dir = 1;
let rafId = 0;

function animateMain(): void {
  if (attract.signal.value) return;
  x += 2.5 * dir;
  if (x >= 288 || x <= 0) dir *= -1;
  box.style.transform = `translateX(${x}px)`;
  rafId = requestAnimationFrame(animateMain);
}

attract.signal.subscribe((isActive) => {
  signalBadge.textContent = `Signal: ${isActive}`;
  app.inert = isActive;

  // Pause & hide the ASCII pointer trail while attract mode is active
  if (isActive) {
    cursor.setAttribute('disabled', '');
    cancelAnimationFrame(rafId);
    statusText.textContent = 'Status: Attract Mode Active (Main loop paused)';
  } else {
    cursor.removeAttribute('disabled');
    if (
      !statusText.textContent?.startsWith('Aborted') &&
      !statusText.textContent?.startsWith('Recovered')
    ) {
      statusText.textContent = attract.disabled
        ? 'Status: Attract Mode Disabled'
        : 'Status: Active (Idle timeout: 5 seconds)';
    }
    wakeLockBadge.textContent = 'WakeLock: Released';
    animateMain();
  }
});

// Lifecycle telemetry & error boundary handlers
attract.addEventListener('attract:start', (e) => {
  wakeLockBadge.textContent = e.detail.wakeLockAcquired
    ? 'WakeLock: Active'
    : attract.hasAttribute('wake-lock')
      ? 'WakeLock: Unavailable/Blocked'
      : 'WakeLock: Off';
});

attract.addEventListener('attract:visibility', (e) => {
  tabBadge.textContent = e.detail.hidden ? 'Tab: Hidden (Paused)' : 'Tab: Visible';
});

attract.addEventListener('attract:error', (e) => {
  statusText.textContent = `Recovered from scene error in ${e.detail.phase}()`;
  sceneSelect.value = 'placeholder';
  attract.setScene(scenes.placeholder);
});

// Interactive test controls
enterBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  setTimeout(() => void attract.enter(), 60);
});

abortTestBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  sceneSelect.value = 'asyncImage';
  attract.setScene(scenes.asyncImage);

  setTimeout(() => {
    void attract.enter();
    setTimeout(() => {
      void attract.exit();
      statusText.textContent = 'Aborted async image load cleanly before fade-in!';
    }, 30);
  }, 60);
});

disableToggle.addEventListener('change', () => {
  attract.disabled = disableToggle.checked;
  statusText.textContent = attract.disabled
    ? 'Status: Attract Mode Disabled'
    : 'Status: Active (Idle timeout: 5 seconds)';
});

errorTestBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  attract.setScene({
    mount() {
      throw new Error('Simulated plugin crash');
    },
    unmount() {}
  });
  setTimeout(() => void attract.enter(), 60);
});