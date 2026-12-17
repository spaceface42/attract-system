import path from 'node:path';

const CSS_URL_PATTERN = /url\(\s*(?:(["'])([^"']+)\1|([^)"']+))\s*\)/gi;
const CSS_IMPORT_PATTERN = /@import\s+(["'])([^"']+)\1/gi;

/**
 * Rebases relative URLs in a partial so it works from the page that embeds it.
 * Mirrors the runtime loader (src/os/partial-loader.ts): src, poster, data-src,
 * srcset, stylesheet links, SVG <image>/<use>, and CSS url()/@import. Links
 * (<a href>) are left alone.
 */
export function rebasePartialHtml(content, relPosix) {
  const dir = path.posix.dirname(relPosix);
  if (dir === '.') return content;

  const rebase = (val) => {
    const trimmed = val.trim();
    if (!trimmed || trimmed.startsWith('/') || /^(?:[a-z]+:|\/\/|#|data:|blob:)/i.test(trimmed)) {
      return val;
    }
    return `./${path.posix.join(dir, trimmed)}`;
  };

  return content
    .replace(
      /\b(src|poster|data-src)=(["'])([^"']+)\2/gi,
      (_m, attr, q, val) => `${attr}=${q}${rebase(val)}${q}`
    )
    .replace(
      /\bsrcset=(["'])([^"']*)\1/gi,
      (_m, q, val) => `srcset=${q}${rebaseSrcset(val, rebase)}${q}`
    )
    .replace(/<(link|image|use|feImage)\b[^>]*>/gi, (tag, name) => {
      const isLink = name.toLowerCase() === 'link';
      if (isLink && !/\brel\s*=\s*["']?[^"'>]*\bstylesheet\b/i.test(tag)) return tag;
      return tag.replace(
        /\b((?:xlink:)?href)=(["'])([^"']+)\2/gi,
        (_m, attr, q, val) => `${attr}=${q}${rebase(val)}${q}`
      );
    })
    .replace(CSS_IMPORT_PATTERN, (_m, q, val) => `@import ${q}${rebase(val)}${q}`)
    .replace(CSS_URL_PATTERN, (m, q, quoted, bare) => {
      const raw = (quoted ?? bare ?? '').trim();
      if (!raw) return m;
      const next = rebase(raw);
      return q ? `url(${q}${next}${q})` : `url(${next})`;
    });
}

/** A URL runs to the next whitespace (data: URIs contain commas), descriptors to the next comma */
export function rebaseSrcset(srcset, rebase) {
  const candidates = [];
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

    candidates.push(descriptors ? `${rebase(url)} ${descriptors}` : rebase(url));
  }

  return candidates.join(', ');
}
