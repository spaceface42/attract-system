import './attract-mode.js';
import type { AttractModeElement, AttractScene, Pausable } from './attract-mode.js';

/** What the kernel needs from a cursor program. The app imports the program itself. */
export interface CursorElement extends HTMLElement {
  configure(options: object): void;
}

export interface AttractAppConfig {
  /** Selector for <attract-mode> host element (default: '#attract') */
  attractSelector?: string;
  /** Create and append <attract-mode> if missing from HTML (default: true) */
  autoCreateAttract?: boolean;
  /** Selector for optional <ascii-cursor> overlay (default: 'ascii-cursor') */
  cursorSelector?: string;
  /** Idle timeout in ms before entering attract mode */
  timeoutMs?: number;
  /** Fade transition duration in ms */
  fadeMs?: number;
  /** Max scene mount duration in ms */
  mountTimeoutMs?: number;
  /** Keep the screen on during attract mode (default: false) */
  wakeLock?: boolean;
  /** Ignore active <video>/<audio> elements when counting idle time */
  ignoreMedia?: boolean;
  /** Named scene registry for this app */
  scenes: Record<string, AttractScene>;
  /** Key in `scenes` to mount initially */
  initialScene: string;
  /** Configures an existing pointer trail; pass `false` to leave it disabled */
  cursor?: object | false;
  /** Hide the page cursor trail automatically while attract mode is active (default: true) */
  hideCursorInAttract?: boolean;
  /** Paused while attract mode is active and resumed afterwards. A <video> or
   *  <audio> that is playing blocks attract mode instead, unless ignoreMedia. */
  pauseInStandby?: readonly Pausable[];
  /** Optional lifecycle hook called immediately with current state and on every enter/exit */
  onAttractStateChange?: (isActive: boolean, attract: AttractModeElement) => void;
}

export interface BootedApp {
  attract: AttractModeElement;
  cursor: CursorElement | null;
  setSceneByKey: (key: string) => boolean;
  dispose: () => void;
}

export function launch(config: AttractAppConfig): BootedApp {
  const selector = config.attractSelector ?? '#attract';
  let attract = document.querySelector<AttractModeElement>(selector);

  if (!attract) {
    if (config.autoCreateAttract === false) {
      throw new Error(`Missing <attract-mode> element (${selector})`);
    }
    attract = document.createElement('attract-mode');
    if (/^#[A-Za-z0-9_-]+$/.test(selector)) {
      attract.id = selector.slice(1);
    }
    document.body.appendChild(attract);
  }

  if (config.timeoutMs !== undefined) attract.setAttribute('timeout', String(config.timeoutMs));
  if (config.fadeMs !== undefined) attract.setAttribute('fade-ms', String(config.fadeMs));
  if (config.mountTimeoutMs !== undefined) {
    attract.setAttribute('mount-timeout', String(config.mountTimeoutMs));
  }
  if (config.wakeLock !== undefined) {
    attract.toggleAttribute('wake-lock', config.wakeLock);
  }
  if (config.ignoreMedia !== undefined) {
    attract.toggleAttribute('ignore-media', config.ignoreMedia);
  }

  const cursorDisabled = config.cursor === false;
  const cursor = document.querySelector<CursorElement>(config.cursorSelector ?? 'ascii-cursor');

  if (cursor) {
    if (cursorDisabled) {
      cursor.setAttribute('disabled', '');
    } else if (config.cursor) {
      cursor.removeAttribute('disabled');
      cursor.configure(config.cursor);
    }
  }

  const setSceneByKey = (key: string): boolean => {
    if (!Object.hasOwn(config.scenes, key)) return false;
    attract.setScene(config.scenes[key]);
    return true;
  };

  if (!setSceneByKey(config.initialScene)) {
    throw new Error(`Unknown initialScene "${config.initialScene}"`);
  }

  const hideInAttract = config.hideCursorInAttract ?? true;

  // A cursor the page disabled itself stays disabled after attract mode
  let cursorHiddenByLauncher = false;

  const dispose = attract.signal.subscribe((isActive) => {
    if (cursor && !cursorDisabled && hideInAttract) {
      if (isActive) {
        if (!cursor.hasAttribute('disabled')) {
          cursor.setAttribute('disabled', '');
          cursorHiddenByLauncher = true;
        }
      } else if (cursorHiddenByLauncher) {
        cursor.removeAttribute('disabled');
        cursorHiddenByLauncher = false;
      }
    }
    for (const item of config.pauseInStandby ?? []) {
      try {
        if (isActive) item.pause();
        else item.resume();
      } catch (error) {
        console.error('launch: pause/resume failed', error);
      }
    }
    config.onAttractStateChange?.(isActive, attract);
  });

  return { attract, cursor, setSceneByKey, dispose };
}