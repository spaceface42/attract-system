// boot demo
// 
import { launch } from '../../os/launcher.js';
import { createHtmlPartialScene } from '../../programs/scenes/html-partial-scene.js';
import { SlidePlayerScene } from '../../programs/scenes/slide-player-scene.js';
import { FloatingImagesScene } from '../../programs/scenes/floating-images-scene.js';
import { createAudioPlayer } from '../../programs/audio-player/audio-player.js';
import '../../programs/html-partial.js';

const appPage = document.getElementById('app') as HTMLElement | null;
const slideshowHost = document.getElementById('slideshow') as HTMLElement | null;
const playerHost = document.getElementById('player') as HTMLElement | null;

const lifecycle = new AbortController();
window.addEventListener('pagehide', () => lifecycle.abort(), { once: true });



let slideshow: SlidePlayerScene | null = null;
if (slideshowHost) {
  slideshow = new SlidePlayerScene({
    innerScene: createHtmlPartialScene('./scenes/slides.html'),
    autoplayMs: 4000,
  });

  slideshow.mount(slideshowHost, lifecycle.signal).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    console.error('Slideshow failed to load', error);
    slideshowHost.textContent = 'The slideshow could not be loaded.';
  });
}



if (playerHost) {
  const audioPlayer = createAudioPlayer({
    skinUrl: './ui/audio-player.html',
    tracks: [
      { src: './audio/track-1.mp3', title: 'Track 1' },
      { src: './audio/track-2.mp3', title: 'Track 2' },
    ],
  });

  audioPlayer.mount(playerHost, lifecycle.signal)?.catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    console.error('Audio player failed to start', error);
  });
}

const floatingImagesScene = new FloatingImagesScene({
  innerScene: createHtmlPartialScene('./scenes/floating-images.html'),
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
  pauseInStandby: slideshow ? [slideshow] : [],
  onAttractStateChange: (isActive: boolean) => {
    if (appPage) appPage.inert = isActive;
  },
});