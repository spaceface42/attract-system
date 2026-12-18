const partialCache = new Map<string, string>();
const MAX_PARTIAL_CACHE_SIZE = 10;
const CSS_URL_PATTERN = /url\(\s*(?:(["'])([^"']+)\1|([^)"']+))\s*\)/gi;
const CSS_IMPORT_PATTERN = /@import\s+(["'])([^"']+)\1/gi;
const DEFAULT_ASSET_ATTRIBUTES = ['src', 'poster', 'data-src'] as const;

export interface PartialLoadOptions {
  /** Cache fetched HTML in an LRU memory cache (default: true) */
  cache?: boolean;
  /** Custom attributes to rebase relative to the partial URL */
  assetAttributes?: string[];
  signal?: AbortSignal;
}

/**
 * Fetches an HTML partial, rebases relative asset URLs via DOM traversal,
 * and caches the processed HTML string in an LRU cache.
 */
export async function loadPartialHtml(
  url: string,
  options: PartialLoadOptions = {}
): Promise<string> {
  // Production builds (--embed) ship partials as <template id="partial:./path">
  const embedded = document.getElementById(`partial:./${url.replace(/^\.?\//, '')}`);
  if (embedded instanceof HTMLTemplateElement) return embedded.innerHTML;

  const resolvedUrl = new URL(url, window.location.href).toString();
  const useCache = options.cache ?? true;
  const assetAttributes = options.assetAttributes
    ? [...options.assetAttributes]
    : [...DEFAULT_ASSET_ATTRIBUTES];
  const cacheKey = JSON.stringify([resolvedUrl, assetAttributes]);

  if (useCache && partialCache.has(cacheKey)) {
    const cached = partialCache.get(cacheKey)!;
    partialCache.delete(cacheKey);
    partialCache.set(cacheKey, cached);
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
  const rebasedHtml = rebaseHtmlDom(rawHtml, resolvedUrl, assetAttributes);

  if (useCache) {
    partialCache.set(cacheKey, rebasedHtml);
    if (partialCache.size > MAX_PARTIAL_CACHE_SIZE) {
      const oldest = partialCache.keys().next().value;
      if (oldest) partialCache.delete(oldest);
    }
  }

  return rebasedHtml;
}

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
    el.setAttribute('srcset', rebaseSrcset(srcset, (val) => rebaseRelativeUrl(val, baseUrl)));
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

  // 5. Rebase url(...) in inline style attributes
  root.querySelectorAll('[style]').forEach((el) => {
    const style = el.getAttribute('style');
    if (style && /url\(/i.test(style)) {
      el.setAttribute(
        'style',
        rebaseCssUrls(style, (val) => rebaseRelativeUrl(val, baseUrl))
      );
    }
  });

  // 6. Rebase SVG references to external files (<image>, <use>, <feImage>)
  root.querySelectorAll('image, use, feImage').forEach((el) => {
    for (const attr of ['href', 'xlink:href']) {
      const val = el.getAttribute(attr);
      if (val) el.setAttribute(attr, rebaseRelativeUrl(val, baseUrl));
    }
  });

  return tpl.innerHTML;
}

/**
 * Rebases the URL of every candidate in a srcset. A URL may contain commas
 * (data: URIs do), so candidates are split the way browsers split them:
 * a URL runs to the next whitespace, descriptors run to the next comma.
 */
function rebaseSrcset(srcset: string, rebaseValue: (value: string) => string): string {
  const candidates: string[] = [];
  let i = 0;

  while (i < srcset.length) {
    while (i < srcset.length && /[\s,]/.test(srcset[i])) i += 1;
    if (i >= srcset.length) break;

    const urlStart = i;
    while (i < srcset.length && !/\s/.test(srcset[i])) i += 1;
    let url = srcset.slice(urlStart, i);
    let descriptors = '';

    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
    } else {
      const descriptorStart = i;
      while (i < srcset.length && srcset[i] !== ',') i += 1;
      descriptors = srcset.slice(descriptorStart, i).trim();
    }

    candidates.push(descriptors ? `${rebaseValue(url)} ${descriptors}` : rebaseValue(url));
  }

  return candidates.join(', ');
}

function rebaseCssUrls(css: string, rebaseValue: (value: string) => string): string {
  const withImports = css.replace(
    CSS_IMPORT_PATTERN,
    (fullMatch, quote: string, value: string) => {
      const nextValue = rebaseValue(value.trim());
      return nextValue === value.trim() ? fullMatch : `@import ${quote}${nextValue}${quote}`;
    }
  );
  return withImports.replace(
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