const htmlCache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();
const CSS_URL_RE = /url\(\s*(?:(["'])([^"']+)\1|([^)"']+))\s*\)/gi;

export class HtmlPartialElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['src'];
  }

  private abortController: AbortController | null = null;
  private resolveLoaded!: () => void;
  private rejectLoaded!: (err: unknown) => void;

  /** Resolves when the partial has been fetched, rebased, and mounted. */
  public readonly loaded: Promise<void>;

  constructor() {
    super();
    this.loaded = new Promise<void>((resolve, reject) => {
      this.resolveLoaded = resolve;
      this.rejectLoaded = reject;
    });
  }

  connectedCallback(): void {
    void this.load();
  }

  disconnectedCallback(): void {
    this.abortController?.abort();
  }

  attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
    if (name === 'src' && oldVal !== newVal && this.isConnected) {
      void this.load();
    }
  }

  async load(): Promise<void> {
    const rawSrc = this.getAttribute('src');
    if (!rawSrc) return;

    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    const resolvedUrl = new URL(rawSrc, window.location.href).toString();
    const useCache = !this.hasAttribute('no-cache');

    try {
      const html = await fetchAndRebase(resolvedUrl, useCache, signal);
      if (signal.aborted) return;

      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const fragment = tpl.content.cloneNode(true) as DocumentFragment;

      if (this.hasAttribute('shadow')) {
        const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
        shadow.replaceChildren(fragment);
      } else if (this.hasAttribute('keep-host')) {
        this.replaceChildren(fragment);
      } else {
        // Default: unwrap and replace <html-partial> directly with its contents
        this.replaceWith(...fragment.childNodes);
      }

      this.dispatchEvent(new CustomEvent('partial:load', { bubbles: true, detail: { url: resolvedUrl } }));
      this.resolveLoaded();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      this.dispatchEvent(new CustomEvent('partial:error', { bubbles: true, detail: { url: resolvedUrl, error } }));
      this.rejectLoaded(error);
    }
  }
}

async function fetchAndRebase(url: string, useCache: boolean, signal: AbortSignal): Promise<string> {
  if (useCache && htmlCache.has(url)) {
    return htmlCache.get(url)!;
  }

  let pending = useCache ? inflight.get(url) : undefined;
  if (!pending) {
    pending = (async () => {
      const res = await fetch(url, {
        headers: { Accept: 'text/html' },
        credentials: 'same-origin',
        signal: useCache ? undefined : signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} loading partial: ${url}`);
      const rebased = rebaseRelativeUrls(await res.text(), url);
      if (useCache) htmlCache.set(url, rebased);
      return rebased;
    })();

    if (useCache) {
      inflight.set(url, pending);
      void pending.finally(() => inflight.delete(url));
    }
  }

  return new Promise<string>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    pending!.then(
      (val) => { signal.removeEventListener('abort', onAbort); resolve(val); },
      (err) => { signal.removeEventListener('abort', onAbort); reject(err); }
    );
  });
}

function rebaseRelativeUrls(rawHtml: string, baseUrl: string): string {
  const tpl = document.createElement('template');
  tpl.innerHTML = rawHtml;
  const root = tpl.content;

  const rebase = (val: string): string => {
    const trimmed = val.trim();
    if (!trimmed || trimmed.startsWith('/') || /^(?:[a-z]+:|\/\/|#|data:|blob:)/i.test(trimmed)) {
      return val;
    }
    return new URL(trimmed, baseUrl).toString();
  };

  root.querySelectorAll('[src], [poster], [data-src]').forEach((el) => {
    for (const attr of ['src', 'poster', 'data-src']) {
      const val = el.getAttribute(attr);
      if (val) el.setAttribute(attr, rebase(val));
    }
  });

  root.querySelectorAll('[srcset]').forEach((el) => {
    const srcset = el.getAttribute('srcset');
    if (!srcset) return;
    el.setAttribute(
      'srcset',
      srcset
        .split(',')
        .map((entry) => {
          const parts = entry.trim().split(/\s+/);
          if (parts[0]) parts[0] = rebase(parts[0]);
          return parts.join(' ');
        })
        .join(', ')
    );
  });

  root.querySelectorAll('link[rel~="stylesheet"][href]').forEach((link) => {
    const href = link.getAttribute('href');
    if (href) link.setAttribute('href', rebase(href));
  });

  root.querySelectorAll('style').forEach((style) => {
    if (style.textContent) {
      style.textContent = style.textContent.replace(CSS_URL_RE, (m, q, quoted, bare) => {
        const raw = (quoted ?? bare ?? '').trim();
        if (!raw) return m;
        const next = rebase(raw);
        return q ? `url(${q}${next}${q})` : `url(${next})`;
      });
    }
  });

  return tpl.innerHTML;
}

customElements.define('html-partial', HtmlPartialElement);