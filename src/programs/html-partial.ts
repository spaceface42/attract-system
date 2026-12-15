import { loadPartialHtml } from '../os/partial-loader.js';

export class HtmlPartialElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['src'];
  }

  private abortController: AbortController | null = null;
  private loadQueued = false;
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
    // Failures are also reported by partial:error, so nobody has to await this
    this.loaded.catch(() => {});
  }

  connectedCallback(): void {
    this.queueLoad();
  }

  disconnectedCallback(): void {
    this.abortController?.abort();
  }

  attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
    if (name === 'src' && oldVal !== newVal && this.isConnected) {
      this.queueLoad();
    }
  }

  /** An upgrade fires both callbacks above; load only once */
  private queueLoad(): void {
    if (this.loadQueued) return;
    this.loadQueued = true;
    queueMicrotask(() => {
      this.loadQueued = false;
      if (this.isConnected) void this.load();
    });
  }

  async load(): Promise<void> {
    const rawSrc = this.getAttribute('src');
    if (!rawSrc) return;

    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    let resolvedUrl = rawSrc;
    const useCache = !this.hasAttribute('no-cache');

    try {
      resolvedUrl = new URL(rawSrc, window.location.href).toString();
      // rawSrc, not resolvedUrl: embedded templates are keyed by relative path
      const html = await loadPartialHtml(rawSrc, { cache: useCache, signal });
      if (signal.aborted) return;

      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const fragment = tpl.content.cloneNode(true) as DocumentFragment;

      // Unwrapping detaches this element, so the event must start from the parent
      let eventTarget: Node = this;

      if (this.hasAttribute('shadow')) {
        const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
        shadow.replaceChildren(fragment);
      } else if (this.hasAttribute('keep-host')) {
        this.replaceChildren(fragment);
      } else {
        // Default: unwrap and replace <html-partial> directly with its contents
        eventTarget = this.parentNode ?? this;
        this.replaceWith(...fragment.childNodes);
      }

      eventTarget.dispatchEvent(new CustomEvent('partial:load', { bubbles: true, detail: { url: resolvedUrl } }));
      this.resolveLoaded();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      this.dispatchEvent(new CustomEvent('partial:error', { bubbles: true, detail: { url: resolvedUrl, error } }));
      this.rejectLoaded(error);
    }
  }
}

if (!customElements.get('html-partial')) {
  customElements.define('html-partial', HtmlPartialElement);
}