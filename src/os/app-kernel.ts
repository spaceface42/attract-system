import './attract-mode.js';
import './ascii-cursor.js';
import type { AttractModeElement, AttractScene } from './attract-mode.js';
import type { AsciiCursor, AsciiCursorConfig } from './ascii-cursor.js';

export interface AttractAppConfig {
  /** Selector for <attract-mode> host element (default: '#attract') */
  attractSelector?: string;
  /** Selector for optional <ascii-cursor> overlay (default: 'ascii-cursor') */
  cursorSelector?: string;
  /** Idle timeout in ms before entering attract mode */
  timeoutMs?: number;
  /** Fade transition duration in ms */
  fadeMs?: number;
  /** Max scene mount duration in ms */
  mountTimeoutMs?: number;
  /** Ignore active <video>/<audio> elements when counting idle time */
  ignoreMedia?: boolean;
  /** Named scene registry for this app */
  scenes: Record<string, AttractScene>;
  /** Key in `scenes` to mount initially */
  initialScene: string;
  /** Optional pointer trail config; omit or pass false to disable */
  cursor?: Partial<AsciiCursorConfig> | false;
  /** Optional lifecycle hook called whenever attract mode enters or exits */
  onAttractStateChange?: (isActive: boolean, attract: AttractModeElement) => void;
}

export interface BootedApp {
  attract: AttractModeElement;
  cursor: AsciiCursor | null;
  setSceneByKey: (key: string) => boolean;
}

export function bootAttractApp(config: AttractAppConfig): BootedApp {
  const attract = document.querySelector<AttractModeElement>(
    config.attractSelector ?? '#attract'
  );
  if (!attract) {
    throw new Error(`Missing <attract-mode> element (${config.attractSelector ?? '#attract'})`);
  }

  if (config.timeoutMs !== undefined) attract.setAttribute('timeout', String(config.timeoutMs));
  if (config.fadeMs !== undefined) attract.setAttribute('fade-ms', String(config.fadeMs));
  if (config.mountTimeoutMs !== undefined) {
    attract.setAttribute('mount-timeout', String(config.mountTimeoutMs));
  }
  if (config.ignoreMedia) attract.setAttribute('ignore-media', '');

  const cursor = document.querySelector<AsciiCursor>(config.cursorSelector ?? 'ascii-cursor');
  if (cursor) {
    if (config.cursor === false) {
      cursor.setAttribute('disabled', '');
    } else if (config.cursor) {
      cursor.configure(config.cursor);
    }
  }

  const setSceneByKey = (key: string): boolean => {
    const next = config.scenes[key];
    if (!next) return false;
    attract.setScene(next);
    return true;
  };

  setSceneByKey(config.initialScene);

  if (config.onAttractStateChange) {
    attract.signal.subscribe((isActive) => {
      config.onAttractStateChange?.(isActive, attract);
    });
  }

  return { attract, cursor, setSceneByKey };
}