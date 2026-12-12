/**
 * What the visitor sees: the shadow DOM, the stage, fading and focus.
 * It knows nothing about the lifecycle; the kernel tells it what to do.
 */
const DEFAULT_TEMPLATE_ID = 'attract-mode-template';
const DEFAULT_STAGE_MARKUP = `
  <style>
    :host {
      --fade-duration: 600ms;
      position: fixed;
      inset: 0;
      background: var(--attract-background, transparent);
      z-index: 9999;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity var(--fade-duration) ease, visibility 0s linear var(--fade-duration);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    :host(.active) {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      cursor: none;
      transition: opacity var(--fade-duration) ease, visibility 0s linear 0s;
    }
    @media (prefers-reduced-motion: reduce) {
      :host, :host(.active) { transition: none; }
    }
    #stage {
      position: relative;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      outline: none;
    }
  </style>
  <div id="stage" part="stage" tabindex="-1" role="region" aria-label="Ambient Attract Screen"></div>
`;

export class Display {
  private readonly shadow: ShadowRoot;
  private element: HTMLDivElement | null = null;
  private previousFocus: HTMLElement | null = null;

  constructor(private readonly host: HTMLElement) {
    this.shadow = host.attachShadow({ mode: 'open' });
  }

  /** The stage if it has been built */
  get current(): HTMLDivElement | null {
    return this.element;
  }

  /** The stage, built from the page's template or the default on first use */
  get stage(): HTMLDivElement {
    if (this.element) return this.element;

    const templateId = this.host.getAttribute('template-id') || DEFAULT_TEMPLATE_ID;
    const tpl = document.getElementById(templateId);
    this.shadow.replaceChildren(
      tpl instanceof HTMLTemplateElement
        ? tpl.content.cloneNode(true)
        : createDefaultStage()
    );

    const stage = this.shadow.getElementById('stage');
    if (!(stage instanceof HTMLDivElement)) {
      throw new Error(`[attract-mode] Missing #stage element inside #${templateId}`);
    }

    this.element = stage;
    return stage;
  }

  /** Discards the stage so the next use rebuilds it */
  reset(): void {
    this.element = null;
    this.shadow.replaceChildren();
  }

  setFade(ms: number): void {
    this.host.style.setProperty('--fade-duration', `${ms}ms`);
  }

  /** How long to wait for the fade-out before the stage can be cleared */
  exitDelay(fadeMs: number): number {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return reduced ? 0 : fadeMs + 50;
  }

  show(): void {
    this.host.classList.add('active');
    this.stage.focus({ preventScroll: true });
  }

  hide(): void {
    this.host.classList.remove('active');
  }

  rememberFocus(): void {
    this.previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  forgetFocus(): void {
    this.previousFocus = null;
  }

  /** Returns a function that puts focus back where it was */
  takeFocus(): () => void {
    const target = this.previousFocus;
    this.previousFocus = null;
    return () => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }
}

function createDefaultStage(): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = DEFAULT_STAGE_MARKUP;
  return template.content.cloneNode(true) as DocumentFragment;
}
