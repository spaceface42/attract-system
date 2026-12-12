import type { AttractScene } from '../os/attract-mode.js';

const partialCache = new Map<string, string>();
const MAX_PARTIAL_CACHE_SIZE = 10;
const CSS_URL_PATTERN = /url\(\s*(?:(["'])([^"']+)\1|([^)"']+))\s*\)/gi;
const DEFAULT_ASSET_ATTRIBUTES = ['src', 'poster', 'data-src'] as const;

export interface HtmlPartialOptions {
  /** Cache fetched HTML in an LRU memory cache (default: true) */
  cache?: boolean;
  /** Custom attributes to rebase relative to the partial URL */
  assetAttributes?: string[];
  /** Wait for all <img> and <link rel="stylesheet"> assets before fading in (default: true) */
  waitForAssets?: boolean;
}

/**
 * Fetches an HTML partial, rebases relative asset URLs via DOM traversal,
 * and caches the processed HTML string in an LRU cache.
 */
export async function loadPartialHtml(
  url: string,
  options: HtmlPartialOptions & { signal?: AbortSignal } = {}
): Promise<string> {
  const resolvedUrl = new URL(url, window.location.href).toString();
  const useCache = options.cache ?? true;

  if (useCache && partialCache.has(resolvedUrl)) {
    const cached = partialCache.get(resolvedUrl)!;
    partialCache.delete(resolvedUrl);
    partialCache.set(resolvedUrl, cached);
    return cached;
  }

  const response = await fetch(resolvedUrl, {
    method: 'GET',
    headers: { Accept: 'text/html' },
    credentials: 'same-origin',
    signal: options.signal
  });

  if (!response.ok) {
    throw new Error(`Partial fetch failed: HTTP ${response.status} (${resolvedUrl})`);
  }

  const rawHtml = await response.text();
  const rebasedHtml = rebaseHtmlDom(
    rawHtml,
    resolvedUrl,
    options.assetAttributes ?? [...DEFAULT_ASSET_ATTRIBUTES]
  );

  if (useCache) {
    partialCache.set(resolvedUrl, rebasedHtml);
    if (partialCache.size > MAX_PARTIAL_CACHE_SIZE) {
      const oldest = partialCache.keys().next().value;
      if (oldest) partialCache.delete(oldest);
    }
  }

  return rebasedHtml;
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
/* Internal DOM & Asset Helpers                                               */
/* -------------------------------------------------------------------------- */

function rebaseHtmlDom(rawHtml: string, baseUrl: string, assetAttributes: string[]): string {
  const tpl = document.createElement('template');
  tpl.innerHTML = rawHtml;
  const root = tpl.content;

  // 1. Rebase standard attributes (src, poster, data-src, etc.)
  const attrSelector = assetAttributes.map((attr) => `[${attr}]`).join(',');
  if (attrSelector) {
    root.querySelectorAll(attrSelector).forEach((el) => {
      for (const attr of assetAttributes) {
        const val = el.getAttribute(attr);
        if (val) {
          el.setAttribute(attr, rebaseRelativeUrl(val, baseUrl));
        }
      }
    });
  }

  // 2. Rebase responsive srcset attributes (<img srcset="..."> / <source srcset="...">)
  root.querySelectorAll('[srcset]').forEach((el) => {
    const srcset = el.getAttribute('srcset');
    if (!srcset) return;
    const rebasedSrcset = srcset
      .split(',')
      .map((candidate) => {
        const parts = candidate.trim().split(/\s+/);
        if (parts.length === 0 || !parts[0]) return candidate;
        parts[0] = rebaseRelativeUrl(parts[0], baseUrl);
        return parts.join(' ');
      })
      .join(', ');
    el.setAttribute('srcset', rebasedSrcset);
  });

  // 3. Rebase <link rel="stylesheet" href="..."> regardless of attribute order
  root.querySelectorAll('link[rel~="stylesheet"][href]').forEach((link) => {
    const href = link.getAttribute('href');
    if (href) {
      link.setAttribute('href', rebaseRelativeUrl(href, baseUrl));
    }
  });

  // 4. Rebase url(...) inside <style> blocks
  root.querySelectorAll('style').forEach((styleEl) => {
    if (styleEl.textContent) {
      styleEl.textContent = rebaseCssUrls(styleEl.textContent, (val) =>
        rebaseRelativeUrl(val, baseUrl)
      );
    }
  });

  return tpl.innerHTML;
}

function rebaseCssUrls(css: string, rebaseValue: (value: string) => string): string {
  return css.replace(
    CSS_URL_PATTERN,
    (fullMatch, quote: string | undefined, quotedValue: string | undefined, bareValue: string | undefined) => {
      const value = (quotedValue ?? bareValue ?? '').trim();
      if (!value) return fullMatch;
      const nextValue = rebaseValue(value);
      if (nextValue === value) return fullMatch;
      return quote ? `url(${quote}${nextValue}${quote})` : `url(${nextValue})`;
    }
  );
}

function rebaseRelativeUrl(value: string, baseUrl: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('/') || /^(?:[a-z]+:|\/\/|#|data:|blob:)/i.test(trimmed)) {
    return value;
  }
  return new URL(trimmed, baseUrl).toString();
}

async function waitForStageAssets(stage: HTMLElement, signal: AbortSignal): Promise<void> {
  const images = Array.from(stage.querySelectorAll('img'));
  const stylesheets = Array.from(stage.querySelectorAll('link[rel~="stylesheet"]')) as HTMLLinkElement[];

  const imagePromises = images.map(async (img) => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!img.complete) {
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
    await img.decode();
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