/** Tracks what the visitor may be watching: playing media and focused iframes. */
export interface MediaDriver {
  readonly mediaPlaying: boolean;
  readonly iframeFocused: boolean;
}

export function watchMedia(
  root: Node,
  signal: AbortSignal,
  onChange: () => void
): MediaDriver {
  const playing = new Set<HTMLMediaElement>();
  let iframeFocused = false;

  const searchRoot =
    root instanceof Document || root instanceof ShadowRoot ? root : document;
  searchRoot.querySelectorAll('video, audio').forEach((el) => {
    if (el instanceof HTMLMediaElement && !el.paused && !el.ended) playing.add(el);
  });

  document.addEventListener(
    'play',
    (e) => {
      if (!(e.target instanceof HTMLMediaElement)) return;
      playing.add(e.target);
      onChange();
    },
    { capture: true, signal }
  );

  for (const type of ['pause', 'ended', 'emptied'] as const) {
    document.addEventListener(
      type,
      (e) => {
        if (e.target instanceof HTMLMediaElement && playing.delete(e.target)) onChange();
      },
      { capture: true, signal }
    );
  }

  window.addEventListener(
    'blur',
    () => {
      if (!(document.activeElement instanceof HTMLIFrameElement)) return;
      iframeFocused = true;
      onChange();
    },
    { signal }
  );

  window.addEventListener(
    'focus',
    () => {
      if (!iframeFocused) return;
      iframeFocused = false;
      onChange();
    },
    { signal }
  );

  return {
    get mediaPlaying() {
      // Elements removed from the page do not always fire 'pause' first
      for (const media of playing) {
        if (!media.isConnected || media.paused || media.ended) playing.delete(media);
      }
      return playing.size > 0;
    },
    get iframeFocused() {
      return iframeFocused;
    }
  };
}
