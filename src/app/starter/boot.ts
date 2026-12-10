import '../../os/attract-mode.js';
import type { AttractModeElement } from '../../os/attract-mode.js';
import { FloatingImagesScene } from '../../scenes/floating-images-scene.js';
import { createHtmlPartialScene } from '../../scenes/html-partial-scene.js';

const ATTRACT = {
  elementId: 'attract',
  // Mapped to the <attract-mode> attributes: timeout, fade-ms, mount-timeout
  idleTimeoutMs: 5000,
  fadeDurationMs: 600,
  mountTimeoutMs: 5000,
} as const;

// Delay before entering attract mode from the button, so the click
// finishes being handled before the overlay takes over.
const ENTER_BUTTON_DELAY_MS = 60;

const FLOATING_IMAGES = {
  partialPath: './scenes/screensaver/floatingimages.html',
  sceneOptions: {
    baseSpeed: 46,
    initialDistribution: 'gaussian',
    repulsionPadding: 28,
    repulsionStrength: 36,
  },
} as const;

/** Reuses an <attract-mode> already in the HTML (config is NOT applied), else creates one. */
function getOrCreateAttractElement(): AttractModeElement {
  const existing = document.getElementById(ATTRACT.elementId) as AttractModeElement | null;
  if (existing) return existing;

  const element = document.createElement('attract-mode') as AttractModeElement;
  element.id = ATTRACT.elementId;
  element.setAttribute('timeout', String(ATTRACT.idleTimeoutMs));
  element.setAttribute('fade-ms', String(ATTRACT.fadeDurationMs));
  element.setAttribute('mount-timeout', String(ATTRACT.mountTimeoutMs));
  document.body.appendChild(element);
  return element;
}

const appRoot = document.getElementById('app');
const attractElement = getOrCreateAttractElement();

attractElement.setScene(
  new FloatingImagesScene({
    innerScene: createHtmlPartialScene(FLOATING_IMAGES.partialPath),
    ...FLOATING_IMAGES.sceneOptions,
  }),
);

// Block interaction with the page while the screensaver is showing.
attractElement.signal.subscribe((isActive) => {
  if (appRoot) appRoot.inert = isActive;
});

const enterButton = document.getElementById('enter-btn');
enterButton?.addEventListener('click', (event) => {
  // Keep this click from reaching the global handler that would immediately dismiss attract mode.
  event.stopPropagation();
  window.setTimeout(() => {
    attractElement.enter().catch((err) => console.error('Failed to enter attract mode', err));
  }, ENTER_BUTTON_DELAY_MS);
});