# `<attract-mode>` — Ambient & Idle Scene System

A zero-dependency Shadow DOM Web Component for managing fullscreen ambient screensavers and idle states in modern web applications.

---

## Core Architecture

The system strictly decouples **presence & lifecycle management** from **visual rendering**:

1. **Host Web Component (`<attract-mode>`):** Encapsulates a fullscreen Shadow DOM overlay (`#stage`). It monitors user presence, media playback, `<iframe>` focus, and tab visibility to manage the idle timer, `WakeLock`, and smooth CSS opacity transitions.
2. **Reactive State & Lifecycle Events:** Exposes both a lightweight `attract.signal` interface (`value` + `subscribe()`) and standard bubbling `CustomEvent` messages (`attract:start`, `attract:stop`, `attract:resize`, `attract:visibility`, `attract:error`) so background page animations or timers can pause and resume cleanly.
3. **Scene Plugins (`AttractScene`):** Self-contained visual modules (`scenes/*.js`) mounted on demand with per-mount `AbortSignal` cancellation, centralized `ResizeObserver` hooks, and automatic error/timeout isolation.

---

## Project Structure

```text
attract-system/
├── index.html          # Verification harness & telemetry demo
├── attract-mode.js     # Core <attract-mode> Web Component & loadImage() helper
├── README.md           # System architecture & API documentation
└── scenes/             # Swappable visual scene plugins
```

---

## Quick Start

> **Note:** Because this system uses native ES Modules (`type="module"`), serve your directory through a local HTTP server (e.g., `npx serve .` or VS Code Live Server) rather than opening `index.html` directly over `file://`.

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Attract Mode</title>
</head>
<body>

  <main id="app">
    <h1>Main Application</h1>
  </main>

  <attract-mode id="attract" timeout="10000" fade-ms="600" mount-timeout="5000"></attract-mode>

  <script type="module">
    import './attract-mode.js';

    const app = document.getElementById('app');
    const attract = document.getElementById('attract');

    // 1. Attach a scene plugin
    attract.setScene({
      mount(stage) {
        stage.innerHTML = '<h1 style="color:#fff">Ambient Mode</h1>';
      },
      unmount(stage) {
        stage.replaceChildren();
      }
    });

    // 2. React to state changes
    attract.signal.subscribe((isActive) => {
      app.inert = isActive;
      isActive ? pauseMainLoop() : resumeMainLoop();
    });
  </script>
</body>
</html>
```

---

## `<attract-mode>` Element API

### HTML Attributes & Properties

| Attribute | JS Property | Default | Description |
| :--- | :--- | :--- | :--- |
| `timeout` | `attract.timeout` (getter) | `10000` | Inactivity duration in milliseconds before entering attract mode. |
| `fade-ms` | `attract.fadeMs` (getter) | `600` | CSS opacity fade-in / fade-out duration in milliseconds. |
| `mount-timeout` | `attract.mountTimeout` (getter) | `5000` | Maximum time in milliseconds allowed for an `async mount()` before aborting and reporting an error. |
| `disabled` | `attract.disabled` (boolean) | `false` | Disables idle tracking and immediately exits if currently active. |
| `ignore-media` | — | `false` | When present, allows attract mode to trigger even while `<video>` or `<audio>` elements are playing. |

### Instance Methods & Getters

* **`attract.setScene(scene)`**: Attaches or hot-swaps an `AttractScene` object. If attract mode is currently active, safely unmounts the previous scene before mounting the new one.
* **`attract.enter()`**: Manually enters attract mode (acquires `WakeLock`, mounts the scene, starts `ResizeObserver`, focuses `#stage`, and fades in).
* **`attract.exit()`**: Manually exits attract mode (releases `WakeLock`, stops `ResizeObserver`, restores focus, fades out, and unmounts the scene after the transition).
* **`attract.resetIdleTimer()`**: Resets the inactivity countdown.
* **`attract.signal`**: Read-only `Signal<boolean>` view of the active state (`attract.signal.value` and `attract.signal.subscribe(fn)`).

---

## Reactive State (`attract.signal`)

`attract.signal` provides a lightweight, read-only reactive interface for pausing main-page loops or toggling `inert` on background content without manual event listener boilerplate:

```javascript
// Read synchronous state anytime
console.log(attract.signal.value); // true | false

// Subscribe to state changes (invoked immediately, then on every enter/exit)
const unsubscribe = attract.signal.subscribe((isActive) => {
  document.getElementById('app').inert = isActive;

  if (isActive) {
    pauseMainLoop();
  } else {
    resumeMainLoop();
  }
});

// Clean up listener later if needed
unsubscribe();
```

---

## Lifecycle Events

All events bubble from `<attract-mode>` (`bubbles: true`) and can be listened to on the element or `document`:

| Event | `event.detail` | When Fired |
| :--- | :--- | :--- |
| `attract:start` | `{ wakeLockAcquired: boolean }` | Attract mode finishes mounting and begins fading in. |
| `attract:stop` | `null` | User activity, tab hide, media playback, or API call exits attract mode. |
| `attract:resize` | `{ width: number, height: number }` | Stage dimensions change while attract mode is active. |
| `attract:visibility` | `{ hidden: boolean }` | Browser tab visibility changes (`document.hidden`). |
| `attract:error` | `{ phase: 'mount' \| 'resize' \| 'unmount', error: Error, scene: AttractScene }` | A scene plugin throws an exception or exceeds `mount-timeout`. |

---

## Scene Plugin Contract (`AttractScene`)

Every scene plugin implements two required methods and one optional method:

```javascript
/**
 * @typedef {Object} AttractScene
 * @property {(stage: HTMLElement, signal: AbortSignal) => void | Promise<void>} mount
 * @property {(width: number, height: number) => void} [resize]
 * @property {(stage: HTMLElement) => void} unmount
 */
```

1. **`mount(stage, signal)`** *(required, sync or `async`)*
   Builds DOM nodes or `<canvas>` elements inside `stage`. Receives a per-mount `AbortSignal` that aborts automatically if the user wakes the screen or `mount-timeout` expires mid-load.
2. **`resize(width, height)`** *(optional)*
   Called immediately after `mount()` resolves and whenever `#stage` changes size while active. Ideal for updating high-DPI `<canvas>` buffers without per-plugin `ResizeObserver` boilerplate.
3. **`unmount(stage)`** *(required)*
   Cancels active `requestAnimationFrame` loops or timers. The core engine automatically runs `stage.replaceChildren()` afterward to guarantee zero leftover DOM nodes.

### Async Image Helper (`loadImage`)

`attract-mode.js` exports `loadImage(src, signal)` to download and decode images off the main thread via `img.decode()` before fade-in, canceling the network request cleanly if `signal` aborts:

```javascript
import { loadImage } from '../attract-mode.js';

export class PhotoScene {
  async mount(stage, signal) {
    const img = await loadImage('https://example.com/photo.jpg', signal);
    img.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block;';
    stage.appendChild(img);
  }

  unmount(stage) {
    stage.replaceChildren();
  }
}
```

---

## Built-In Safeguards

* **Throttled Pointer Tracking:** Ignores micro-jitter while awake (`250ms` throttle) and requires `> 10px` of pointer movement to wake once active.
* **Screen Wake Lock:** Automatically requests `navigator.wakeLock.request('screen')` on `enter()` and releases it on `exit()`.
* **Media & `<iframe>` Awareness:** Automatically pauses the idle countdown while any `<video>` or `<audio>` element is playing (unless `ignore-media` is set) or while focus is inside an `<iframe>`.
* **Graceful Fade-Out Cleanup:** On `exit()`, pointer events unblock immediately while CSS `opacity` transitions out; `scene.unmount()` runs after the fade completes so visuals do not abruptly pop out.
* **Error & Timeout Isolation:** Exceptions in `mount()`, `resize()`, or `unmount()`—or stalled async loads exceeding `mount-timeout`—are caught, logged, and emitted via `attract:error` without trapping the user on a blank overlay.
* **Accessibility & Reduced Motion:** Saves and restores `document.activeElement` across `enter()` / `exit()` and honors `prefers-reduced-motion: reduce`.