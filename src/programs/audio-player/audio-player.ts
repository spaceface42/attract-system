/**
 * A small MP3 player: play/pause, stop, playhead scrubbing & time readout,
 * volume, and previous/next when there is more than one track. Mounts an
 * external HTML skin into the page and binds to its controls.
 */
import type { AttractScene } from '../../os/attract-mode.js';
import { clamp } from '../../lib/math.js';
import { loadPartialHtml } from '../../os/partial-loader.js';

export interface AudioTrack {
  src: string;
  title?: string;
}

export interface AudioPlayerOptions {
  tracks: AudioTrack[];
  /** URL of the HTML skin fragment, relative to the page */
  skinUrl: string;
  /** Cache fetched skin HTML (default: true) */
  cacheSkin?: boolean;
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

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function createAudioPlayer(options: AudioPlayerOptions): AttractScene {
  if (!Array.isArray(options.tracks) || options.tracks.length === 0) {
    throw new Error('Audio player needs at least one track');
  }

  const tracks = [...options.tracks];
  const skinUrl = options.skinUrl;
  const cacheSkin = options.cacheSkin ?? true;
  let volume = clamp(options.volume ?? 0.8, 0, 1);
  let index = 0;
  let controller: AbortController | null = null;
  let audio: HTMLAudioElement | null = null;
  // Changes on every mount and unmount, so a slow skin load knows it is outdated
  let generation = 0;

  function release(): void {
    generation += 1;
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
      const mine = generation;

      const skinHtml = await loadPartialHtml(skinUrl, { cache: cacheSkin, signal });
      if (signal.aborted || mine !== generation) return;

      const tpl = document.createElement('template');
      tpl.innerHTML = skinHtml;
      const fragment = tpl.content.cloneNode(true) as DocumentFragment;

      const root =
        fragment.querySelector<HTMLElement>('.audio-player') ??
        fragment.firstElementChild;
      if (!(root instanceof HTMLElement)) {
        throw new Error(`Audio player skin missing root element (${skinUrl})`);
      }

      controller = new AbortController();
      const listen = { signal: controller.signal };

      // Keep <audio> in the DOM so <attract-mode> can observe active playback
      const player =
        fragment.querySelector<HTMLAudioElement>('[data-audio-element]') ??
        fragment.querySelector<HTMLAudioElement>('audio') ??
        document.createElement('audio');
      player.preload = 'metadata';
      player.volume = volume;
      if (!player.isConnected && !fragment.contains(player)) {
        root.append(player);
      }
      audio = player;

      const title = fragment.querySelector<HTMLElement>('[data-audio-title]');
      if (title && !title.hasAttribute('aria-live')) {
        title.setAttribute('aria-live', 'polite');
      }

      const currentTimeEl = fragment.querySelector<HTMLElement>('[data-audio-current]');
      const durationEl = fragment.querySelector<HTMLElement>('[data-audio-duration]');
      const seekBar = fragment.querySelector<HTMLInputElement>('[data-audio-seek]');
      const prevBtn = fragment.querySelector<HTMLButtonElement>('[data-audio-prev]');
      const toggleBtn = fragment.querySelector<HTMLButtonElement>('[data-audio-toggle]');
      const stopBtn = fragment.querySelector<HTMLButtonElement>('[data-audio-stop]');
      const nextBtn = fragment.querySelector<HTMLButtonElement>('[data-audio-next]');
      const volumeSlider = fragment.querySelector<HTMLInputElement>('[data-audio-volume]');

      const hasMultipleTracks = tracks.length > 1;
      if (prevBtn) prevBtn.hidden = !hasMultipleTracks;
      if (nextBtn) nextBtn.hidden = !hasMultipleTracks;

      const name = (): string => getTrackTitle(tracks[index]);

      const setTitle = (text: string): void => {
        if (title) title.textContent = text;
      };

      let isScrubbing = false;

      const updateProgressFill = (): void => {
        if (!seekBar) return;
        const max = Number(seekBar.max) || 0;
        const current = Number(seekBar.value) || 0;
        const pct = max > 0 ? clamp((current / max) * 100, 0, 100) : 0;
        root.style.setProperty('--audio-progress', `${pct}%`);
      };

      const syncPlayhead = (): void => {
        const duration =
          Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0;
        const current = Number.isFinite(player.currentTime)
          ? clamp(player.currentTime, 0, duration || player.currentTime)
          : 0;

        if (seekBar) {
          seekBar.max = String(duration);
          seekBar.disabled = duration <= 0;
          if (!isScrubbing) {
            seekBar.value = String(current);
          }
        }

        const displaySeconds =
          isScrubbing && seekBar ? Number(seekBar.value) : current;
        if (currentTimeEl) currentTimeEl.textContent = formatTime(displaySeconds);
        if (durationEl) durationEl.textContent = formatTime(duration);
        updateProgressFill();
      };

      const resetPlayhead = (): void => {
        isScrubbing = false;
        if (seekBar) {
          seekBar.value = '0';
          seekBar.max = '0';
          seekBar.disabled = true;
        }
        if (currentTimeEl) currentTimeEl.textContent = '0:00';
        if (durationEl) durationEl.textContent = '0:00';
        updateProgressFill();
      };

      const load = (next: number): void => {
        index = ((next % tracks.length) + tracks.length) % tracks.length;
        resetPlayhead();
        player.src = tracks[index].src;
        setTitle(name());
      };

      const play = (): void => {
        player.play().catch((error: unknown) => {
          // AbortError only means another track or a pause came first
          if (error instanceof Error && error.name === 'AbortError') return;
          if (error instanceof DOMException && error.name === 'AbortError') return;
          setTitle(`Cannot play: ${name()}`);
        });
      };

      const skip = (step: number): void => {
        const wasPlaying = !player.paused;
        load(index + step);
        if (wasPlaying) play();
      };

      prevBtn?.addEventListener('click', () => skip(-1), listen);
      toggleBtn?.addEventListener(
        'click',
        () => (player.paused ? play() : player.pause()),
        listen
      );
      stopBtn?.addEventListener('click', () => {
        player.pause();
        player.currentTime = 0;
        syncPlayhead();
      }, listen);
      nextBtn?.addEventListener('click', () => skip(1), listen);

      if (seekBar) {
        seekBar.addEventListener('pointerdown', () => {
          if (!seekBar.disabled) isScrubbing = true;
        }, listen);

        seekBar.addEventListener('input', () => {
          if (seekBar.disabled) return;
          const previewSeconds = Number(seekBar.value);
          if (currentTimeEl) currentTimeEl.textContent = formatTime(previewSeconds);
          updateProgressFill();
          if (!isScrubbing) {
            player.currentTime = previewSeconds;
          }
        }, listen);

        const commitSeek = (): void => {
          if (!isScrubbing) return;
          isScrubbing = false;
          if (!seekBar.disabled) {
            player.currentTime = Number(seekBar.value);
          }
          syncPlayhead();
        };

        seekBar.addEventListener('change', commitSeek, listen);
        seekBar.addEventListener('pointerup', commitSeek, listen);
        seekBar.addEventListener('pointercancel', commitSeek, listen);
      }

      if (volumeSlider) {
        volumeSlider.value = String(volume);
        volumeSlider.addEventListener('input', () => {
          volume = clamp(Number(volumeSlider.value), 0, 1);
          player.volume = volume;
        }, listen);
      }

      const sync = (): void => {
        if (toggleBtn) toggleBtn.textContent = player.paused ? 'Play' : 'Pause';
      };

      player.addEventListener('play', sync, listen);
      player.addEventListener('pause', sync, listen);
      player.addEventListener('loadedmetadata', syncPlayhead, listen);
      player.addEventListener('durationchange', syncPlayhead, listen);
      player.addEventListener('timeupdate', syncPlayhead, listen);
      player.addEventListener('error', () => {
        resetPlayhead();
        setTitle(`Cannot play: ${name()}`);
      }, listen);
      // Go on to the next track, but stop after the last one
      player.addEventListener('ended', () => {
        syncPlayhead();
        if (index < tracks.length - 1) {
          load(index + 1);
          play();
        } else {
          sync();
        }
      }, listen);

      load(index);
      sync();
      stage.replaceChildren(fragment);
      signal.addEventListener('abort', release, { once: true, signal: controller.signal });
    },

    unmount(stage) {
      release();
      stage.replaceChildren();
    }
  };
}