/** The scenes this app offers, keyed by the values of #scene-select */
import { loadImage, type AttractScene } from '../../os/attract-mode.js';
import { DebugScene } from '../../programs/scenes/debug-scene.js';
import { FloatingImagesScene } from '../../programs/scenes/floating-images-scene.js';
import {
  createHtmlPartialScene,
  createInlineTemplateScene
} from '../../programs/scenes/html-partial-scene.js';
import { SlideshowScene } from '../../programs/scenes/slideshow-scene.js';
import { setStatus } from './page.js';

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
    setStatus('Status: Downloading & decoding async image...');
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

export const scenes: Record<string, AttractScene> = {
  placeholder: debugScene,
  floating: floatingImagesScene,
  slideshow: slideshowScene,
  slideshowPartial: slideshowPartialScene,
  asyncImage: asyncImageScene,
  inlineTemplate: inlineTemplateScene,
  externalPartial: welcomePartialScene
};
