import '../../os/attract-mode.js';
import type { AttractModeElement } from '../../os/attract-mode.js';
import { FloatingImagesScene } from '../../scenes/floating-images-scene.js';
import { createHtmlPartialScene } from '../../scenes/html-partial-scene.js';

const ATTRACT_CONFIG = {
  elementId: 'attract',
  idleTimeoutMs: 5000,
  fadeDurationMs: 600,
  mountTimeoutMs: 5000,
  manualEnterDelayMs: 60,
} as const;

const FLOATING_IMAGES_CONFIG = {
  partialPath: './scenes/screensaver/floatingimages.html',
  baseSpeed: 46,
  initialDistribution: 'gaussian' as const,
  repulsionPadding: 28,
  repulsionStrength: 36,
};

function resolveAttractElement(): AttractModeElement {
  const existing = document.getElementById(ATTRACT_CONFIG.elementId) as AttractModeElement | null;
  if (existing) return existing;

  const element = document.createElement('attract-mode') as AttractModeElement;
  element.id = ATTRACT_CONFIG.elementId;
  element.setAttribute('timeout', String(ATTRACT_CONFIG.idleTimeoutMs));
  element.setAttribute('fade-ms', String(ATTRACT_CONFIG.fadeDurationMs));
  element.setAttribute('mount-timeout', String(ATTRACT_CONFIG.mountTimeoutMs));
  document.body.appendChild(element);
  return element;
}

const pageContent = document.getElementById('app');
const attractElement = resolveAttractElement();

const floatingImagesScene = new FloatingImagesScene({
  innerScene: createHtmlPartialScene(FLOATING_IMAGES_CONFIG.partialPath),
  baseSpeed: FLOATING_IMAGES_CONFIG.baseSpeed,
  initialDistribution: FLOATING_IMAGES_CONFIG.initialDistribution,
  repulsionPadding: FLOATING_IMAGES_CONFIG.repulsionPadding,
  repulsionStrength: FLOATING_IMAGES_CONFIG.repulsionStrength,
});

attractElement.setScene(floatingImagesScene);

attractElement.signal.subscribe((isAttractActive) => {
  if (pageContent) {
    pageContent.inert = isAttractActive;
  }
});

const enterButton = document.getElementById('enter-btn');
enterButton?.addEventListener('click', (event) => {
  event.stopPropagation();
  window.setTimeout(() => {
    void attractElement.enter();
  }, ATTRACT_CONFIG.manualEnterDelayMs);
});