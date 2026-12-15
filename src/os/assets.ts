/**
 * Loads and decodes an image off the main thread, aborting cleanly if signal fires.
 */
export function loadImage(src: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const img = new Image();
    const cleanup = (): void => {
      signal?.removeEventListener('abort', onAbort);
      img.onload = null;
      img.onerror = null;
    };
    const onAbort = (): void => {
      img.src = '';
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          // The image has loaded. Some browsers reject decode() for images
          // such as SVGs without a size; that must not discard it.
          await img.decode().catch(() => {});
        }
        if (signal?.aborted) {
          cleanup();
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        cleanup();
        resolve(img);
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    img.onerror = () => {
      cleanup();
      reject(new Error(`Failed to load image: ${src}`));
    };

    img.src = src;
  });
}

/**
 * Loads multiple images in parallel; skips broken URLs with a warning instead of failing the batch.
 */
export async function loadImages(
  sources: readonly string[],
  signal?: AbortSignal
): Promise<HTMLImageElement[]> {
  const results = await Promise.allSettled(
    sources.map((src) => loadImage(src, signal))
  );

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const loaded: HTMLImageElement[] = [];
  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    if (result.status === 'fulfilled') {
      loaded.push(result.value);
    } else {
      if (result.reason instanceof DOMException && result.reason.name === 'AbortError') {
        throw result.reason;
      }
      console.warn(`[assets] Failed to load "${sources[i]}":`, result.reason);
    }
  }

  return loaded;
}

/**
 * Fetches and parses JSON with AbortSignal support.
 */
export async function loadJson<T = unknown>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch JSON (${response.status}): ${url}`);
  }

  return (await response.json()) as T;
}