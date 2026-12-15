import type { AttractScene } from '../../os/attract-mode.js';

import { loadPartialHtml } from '../../os/partial-loader.js';

export interface HtmlPartialOptions {
  /** Cache fetched HTML in an LRU memory cache (default: true) */
  cache?: boolean;
  /** Custom attributes to rebase relative to the partial URL */
  assetAttributes?: string[];
  /** Wait for all <img> and <link rel="stylesheet"> assets before fading in (default: true) */
  waitForAssets?: boolean;
}

/**
 * Creates an AttractScene from an external .html partial file.
 */
export function createHtmlPartialScene(
  partialUrl: string,
  options: HtmlPartialOptions = {}
): AttractScene {
  const waitForAssets = options.waitForAssets ?? true;

  return {
    async mount(stage: HTMLElement, signal: AbortSignal): Promise<void> {
      const html = await loadPartialHtml(partialUrl, { ...options, signal });
      if (signal.aborted) return;

      const tpl = document.createElement('template');
      tpl.innerHTML = html;

      const fragment = tpl.content.cloneNode(true) as DocumentFragment;
      stage.appendChild(fragment);

      if (waitForAssets) {
        await waitForStageAssets(stage, signal);
      }
    },
    unmount(stage: HTMLElement): void {
      stage.replaceChildren();
    }
  };
}

/**
 * Creates an AttractScene from an inline <template id="..."> already in your main HTML.
 */
export function createInlineTemplateScene(
  templateId: string,
  options: Pick<HtmlPartialOptions, 'waitForAssets'> = {}
): AttractScene {
  const waitForAssets = options.waitForAssets ?? true;

  return {
    async mount(stage: HTMLElement, signal: AbortSignal): Promise<void> {
      const tpl = document.getElementById(templateId);
      if (!(tpl instanceof HTMLTemplateElement)) {
        throw new Error(`Inline template #${templateId} not found`);
      }

      const fragment = tpl.content.cloneNode(true) as DocumentFragment;
      stage.appendChild(fragment);

      if (waitForAssets) {
        await waitForStageAssets(stage, signal);
      }
    },
    unmount(stage: HTMLElement): void {
      stage.replaceChildren();
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Internal Asset Helpers                                                     */
/* -------------------------------------------------------------------------- */

async function waitForStageAssets(stage: HTMLElement, signal: AbortSignal): Promise<void> {
  const images = Array.from(stage.querySelectorAll('img'));
  const stylesheets = Array.from(stage.querySelectorAll('link[rel~="stylesheet"]')) as HTMLLinkElement[];

  const imagePromises = images.map(async (img) => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    let loadedNow = false;
    if (!img.complete) {
      loadedNow = true;
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        signal.addEventListener('abort', onAbort, { once: true });
        img.onload = () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        };
        img.onerror = () => {
          signal.removeEventListener('abort', onAbort);
          reject(new Error(`Failed to load image: ${img.src}`));
        };
      });
    }
    try {
      await img.decode();
    } catch (error) {
      // An image that just fired load is not broken, whatever decode() says
      if (!loadedNow && img.naturalWidth === 0) throw error;
    }
  });
  // A broken image is removed; the scene fails only if every image is broken
  const imagesSettled = Promise.allSettled(imagePromises).then((results) => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    let failed = 0;
    results.forEach((result, index) => {
      if (result.status !== 'rejected') return;
      failed += 1;
      console.warn('HtmlPartialScene: skipping broken image', images[index].src);
      images[index].remove();
    });
    if (failed > 0 && failed === images.length) {
      throw new Error('No image in the partial could be loaded');
    }
  });

  const cssPromises = stylesheets.map(async (link) => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (link.sheet) return;
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
      link.onload = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      link.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error(`Failed to load stylesheet: ${link.href}`));
      };
    });
  });

  await Promise.all([imagesSettled, ...cssPromises]);
}