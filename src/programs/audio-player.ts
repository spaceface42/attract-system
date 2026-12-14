/**
 * A small MP3 player: play/pause, stop, volume, and previous/next when there is
 * more than one track. Mount it on the page; it needs no markup of its own.
 */
import type { AttractScene } from '../os/attract-mode.js';
import { clamp } from '../lib/math.js';

export interface AudioTrack {
  src: string;
  title?: string;
}

export interface AudioPlayerOptions {
  tracks: AudioTrack[];
  /** Start volume from 0 to 1 (default: 0.8) */
  volume?: number;
}

function getTrackTitle(track: AudioTrack): string {
  const explicitTitle = track.title?.trim();
  if (explicitTitle) return explicitTitle;

  const cleanPath = track.src.split(/[?#]/, 1)[0].replace(/\/+$/, '');
  const filename = cleanPath.split('/').pop()?.trim();
  return filename || 'Untitled track';
}

export function createAudioPlayer(options: AudioPlayerOptions): AttractScene {
  if (!Array.isArray(options.tracks) || options.tracks.length === 0) {
    throw new Error('Audio player needs at least one track');
  }

  const tracks = [...options.tracks];
  let volume = clamp(options.volume ?? 0.8, 0, 1);
  let index = 0;
  let controller: AbortController | null = null;
  let audio: HTMLAudioElement | null = null;

  function release(): void {
    controller?.abort();
    controller = null;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load(); // drops the download
    audio = null;
  }

  return {
    async mount(stage, signal) {
      release();
      if (signal.aborted) return;
      if (tracks.length === 0) {
        throw new Error('Audio player needs at least one track');
      }

      controller = new AbortController();
      const listen = { signal: controller.signal };

      // The element stays in the page, so <attract-mode> can see that it plays
      const player = document.createElement('audio');
      player.preload = 'metadata';
      player.volume = volume;
      audio = player;

      const root = document.createElement('div');
      root.className = 'audio-player';

      const title = document.createElement('p');
      title.className = 'audio-player-title';
      title.setAttribute('aria-live', 'polite');

      const button = (label: string, onClick: () => void): HTMLButtonElement => {
        const el = document.createElement('button');
        el.type = 'button';
        el.textContent = label;
        el.addEventListener('click', onClick, listen);
        return el;
      };

      const name = (): string => getTrackTitle(tracks[index]);

      const load = (next: number): void => {
        index = ((next % tracks.length) + tracks.length) % tracks.length;
        player.src = tracks[index].src;
        title.textContent = name();
      };

      const play = (): void => {
        player.play().catch((error: unknown) => {
          // AbortError only means another track or a pause came first
          if (error instanceof Error && error.name === 'AbortError') return;
          if (error instanceof DOMException && error.name === 'AbortError') return;
          title.textContent = `Cannot play: ${name()}`;
        });
      };

      const skip = (step: number): void => {
        const wasPlaying = !player.paused;
        load(index + step);
        if (wasPlaying) play();
      };

      const toggle = button('Play', () => (player.paused ? play() : player.pause()));
      const stop = button('Stop', () => {
        player.pause();
        player.currentTime = 0;
      });

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '1';
      slider.step = '0.05';
      slider.value = String(volume);
      slider.setAttribute('aria-label', 'Volume');
      slider.addEventListener('input', () => {
        volume = Number(slider.value);
        player.volume = volume;
      }, listen);

      const sync = (): void => {
        toggle.textContent = player.paused ? 'Play' : 'Pause';
      };
      player.addEventListener('play', sync, listen);
      player.addEventListener('pause', sync, listen);
      player.addEventListener('error', () => {
        title.textContent = `Cannot play: ${name()}`;
      }, listen);
      // Go on to the next track, but stop after the last one
      player.addEventListener('ended', () => {
        if (index < tracks.length - 1) {
          load(index + 1);
          play();
        } else {
          sync();
        }
      }, listen);

      root.append(title);
      if (tracks.length > 1) root.append(button('Prev', () => skip(-1)));
      root.append(toggle, stop);
      if (tracks.length > 1) root.append(button('Next', () => skip(1)));
      root.append(slider, player);

      load(index);
      stage.replaceChildren(root);
      signal.addEventListener('abort', release, { once: true, signal: controller.signal });
    },

    unmount(stage) {
      release();
      stage.replaceChildren();
    }
  };
}