# Attract Mode System (`<attract-mode>` + `<ascii-cursor>`)

A zero-dependency, Shadow DOM Web Component suite built in strict TypeScript for managing fullscreen ambient screensavers, idle states, and interactive ASCII pointer trails in modern web applications.

---

## Project Structure

`public/` is a 100% disposable build output directory (gitignored and wiped on every build). All source code, scenes, and per-app HTML entries live under `src/`:

```text
attract-system/
├── .gitignore                        # Ignores node_modules/, public/, *.tsbuildinfo, .DS_Store
├── package.json                      # Per-app build & serve scripts
├── tsconfig.json                     # Strict ES2022 compiler config (src/ -> public/dist/)
├── README.md                         # System architecture & API documentation
├── public/                           # Generated build output (wiped & rebuilt per app)
│   ├── index.html                    # Copied from the active src/app/<name>/index.html
│   ├── scenes/                       # Copied app partials (when used by the active app)
│   └── dist/                         # Compiled native ES modules (.js, .d.ts, .js.map)
└── src/
    ├── lib/                          # Pure shared math & placement helpers
    ├── os/                           # Core Web Components (zero markup in TypeScript)
    │   ├── attract-mode.ts           # <attract-mode> engine, ReadonlySignal & loadImage()
    │   └── ascii-cursor.ts           # <ascii-cursor> organic ASCII pointer trail overlay
    ├── scenes/                       # Reusable AttractScene plugins
    │   ├── debug-scene.ts            # Live stage dimensions, DPR & uptime plugin
    │   ├── floating-images-scene.ts  # Sub-pixel physics & soft repulsion scene
    │   ├── html-partial-scene.ts     # External .html partial & inline <template> loader
    │   ├── playlist-scene.ts         # Timed scene rotation wrapper
    │   └── slideshow-scene.ts        # Web Animations API Ken Burns photo slideshow
    └── app/                          # Isolated app targets (each with its own HTML + boot)
        ├── spaceface/                # Full light-theme verification & scene harness
        │   ├── index.html
        │   ├── scenes/               # Spaceface HTML partials (welcome.html, slideshow.html, etc.)
        │   └── boot.ts
        ├── starter/                  # Barebones template for cloning new apps
        │   ├── index.html
        │   └── boot.ts
        └── cursor/                   # Standalone <ascii-cursor> playground app
            ├── index.html
            └── boot.ts
```

---

## Setup, Build & Serve

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Build and serve a specific app** (wipes `public/`, compiles `src/` → `public/dist/`, copies that app's `index.html`, and launches `npx serve public`):
   ```bash
   # Full light-theme demo & scene harness
   npm run start:spaceface

   # Barebones starter template
   npm run start:starter

   # Standalone ASCII cursor playground
   npm run start:cursor
   ```

3. **Build-only commands** (without starting the HTTP server):
   ```bash
   npm run build:spaceface
   npm run build:starter
   npm run build:cursor
   ```

4. **Serve an already-built `public/` directory:**
   ```bash
   npm run serve
   ```

### Adding a New App
1. Copy `src/app/starter/` to `src/app/<your-app>/`.
2. Update the module script path in `src/app/<your-app>/index.html` to `./dist/app/<your-app>/boot.js`.
3. Add `"build:<your-app>"` and `"start:<your-app>"` scripts to `package.json`.

---

## Quick Start

`<attract-mode>` can be declared in HTML or created dynamically. `<ascii-cursor>` is opt-in: it is used only when the HTML contains the element, or when an app explicitly creates it in `boot.ts`. `<attract-mode>` uses `<template id="attract-mode-template">` when present; otherwise it creates a transparent built-in stage so dynamic bootstrapping still works. Use a template when an app needs custom overlay styling:

```html
<template id="attract-mode-template">
  <style>
    :host {
      --fade-duration: 600ms;
      position: fixed;
      inset: 0;
      background: var(--attract-background, rgba(248, 250, 252, 0.96));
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
      :host, :host(.active) {
        transition: none;
      }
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
</template>

<script type="module" src="./dist/app/starter/boot.js"></script>
```

```ts
import '../../os/attract-mode.js';
import '../../programs/ascii-cursor.js';
import type { AttractModeElement } from '../../os/attract-mode.js';
import type { AsciiCursor } from '../../programs/ascii-cursor.js';
import { DebugScene } from '../../programs/debug-scene.js';

const attract = document.createElement('attract-mode') as AttractModeElement;
attract.id = 'attract';
attract.setAttribute('timeout', '5000');
attract.setAttribute('fade-ms', '600');
attract.setAttribute('mount-timeout', '5000');
document.body.appendChild(attract as unknown as HTMLElement);

const cursor = document.createElement('ascii-cursor') as AsciiCursor;
cursor.configure({ glyphColor: '#0284c7', blendMode: 'multiply' });
document.body.appendChild(cursor as unknown as HTMLElement);

attract.setScene(
  new DebugScene({
    title: 'STARTER STAGE READY',
    accentColor: '#0284c7',
    showGrid: true
  })
);

// Pause background loops and disable the pointer trail while attract mode is active
attract.signal.subscribe((isActive) => {
  document.getElementById('app')!.inert = isActive;
  if (isActive) {
    cursor.setAttribute('disabled', '');
  } else {
    cursor.removeAttribute('disabled');
  }
});
```

---

## `<attract-mode>` Element API

### HTML Attributes & Properties

| Attribute | JS Property | Default | Description |
| :--- | :--- | :--- | :--- |
| `timeout` | `attract.timeout` (`number`) | `10000` | Inactivity duration in ms before entering attract mode. |
| `fade-ms` | `attract.fadeMs` (`number`) | `600` | CSS opacity fade-in / fade-out duration in ms. |
| `mount-timeout` | `attract.mountTimeout` (`number`) | `5000` | Max ms allowed for an async `mount()` before aborting and emitting `attract:error`. |
| `template-id` | — | `'attract-mode-template'` | Optional ID of the `<template>` element cloned into Shadow DOM for `#stage`; a built-in transparent stage is used when it is missing. |
| `disabled` | `attract.disabled` (`boolean`) | `false` | Disables idle tracking and exits immediately if active. |
| `ignore-media` | — | `false` | When present, allows attract mode to trigger while `<video>` or `<audio>` is playing. |

### Instance Methods & Getters

* **`attract.setScene(scene: AttractScene | null)`**: Attaches or hot-swaps a scene plugin. Safely aborts and unmounts any active scene before mounting the replacement.
* **`attract.enter(): Promise<void>`**: Manually activates attract mode (requests `ScreenWakeLock`, mounts the scene with a fresh `AbortSignal` and `operationId`, starts the stage `ResizeObserver`, and fades in).
* **`attract.exit(): Promise<void>`**: Manually exits attract mode (releases `ScreenWakeLock`, disconnects `ResizeObserver`, restores previous focus, fades out, and unmounts the scene after the transition).
* **`attract.resetIdleTimer(): void`**: Resets the inactivity countdown.
* **`attract.signal: ReadonlySignal<boolean>`**: Read-only reactive view of the active state (`attract.signal.value` and `attract.signal.subscribe(fn)`).
* **`attract.state`**: Lifecycle state: `disconnected`, `idle`, `mounting`, `active`, or `exiting`.

### Custom Events

| Event Name | `e.detail` Payload | When Fired |
| :--- | :--- | :--- |
| `attract:start` | `{ wakeLockAcquired: boolean }` | Idle timeout reached (or `enter()` called) and scene mounted. |
| `attract:stop` | `null` | User input detected (`>10px` pointer move, click, key, wheel), tab hidden, or `exit()` called. |
| `attract:resize` | `{ width: number, height: number }` | Stage dimensions changed while attract mode is active. |
| `attract:visibility` | `{ hidden: boolean }` | Document visibility state changed (`visibilitychange`). |
| `attract:error` | `{ phase: 'mount' \| 'resize' \| 'unmount', error: unknown, scene: AttractScene \| null, sceneName: string \| null }` | A scene plugin threw an error or exceeded `mount-timeout`. |

---

## `<ascii-cursor>` Element API

A self-contained, Shadow DOM `<canvas>` pointer trail component (`src/programs/ascii-cursor.ts`) that renders organic, noise-modulated ASCII glyphs (`-`, `>`, `o`) on pointer movement and automatically stops its `requestAnimationFrame` loop once all cells decay.

### Attributes & `configure(options)`

| Attribute | Config Key | Default | Description |
| :--- | :--- | :--- | :--- |
| `color` | `glyphColor` | `'#243269'` | Fill color for rendered ASCII glyphs (use `#0284c7` for light themes). |
| `blend-mode` | `blendMode` | `'multiply'` | CSS `mix-blend-mode` (`'multiply'` for light backgrounds, `'screen'` for dark). |
| `opacity` | `maxOpacity` | `0.85` | Peak glyph opacity (`0`–`1`). |
| `radius` | `radius` | `38` | Base brush radius in pixels (morphs dynamically between `minRadius` and `maxRadius`). |
| `font-size` | `fontSize` | `10` | Monospace glyph font size in pixels. |
| `col-width` / `row-height` | `colWidth` / `rowHeight` | `10` / `12` | Character grid cell spacing in pixels. |
| `trail-decay` / `idle-decay` | `trailDecay` / `idleDecay` | `0.015` / `0.042` | Per-frame energy decay while moving vs. idle. |
| `show-ring` | `showRing` | `true` | Enables fast-motion `'o'` ring glyphs around the pointer center. |
| `disabled` | — | `false` | Clears the canvas and suspends pointer tracking when present. |

---

## Built-In Safeguards

* **Operation-Token & Race Protection**: Every `enter()` and `setScene()` increments a monotonic `operationId` alongside a per-mount `AbortController`, ensuring late-resolving `WakeLock` requests or superseded async mounts release cleanly and never overwrite a newer state.
* **Throttled Presence Detection**: While awake on the main page, `pointermove` resets are throttled to once every `250ms`. While in attract mode, pointer movement wakes immediately once distance exceeds `10px` (ignoring optical sensor jitter).
* **Startup & Live Media / `<iframe>` Awareness**: Scans already-playing `<video>` and `<audio>` elements on connect and listens in capture phase for `play`/`pause`/`ended` events, pausing the idle timer during playback (unless `ignore-media` is set) or while focus is inside an `<iframe>`.
* **Error Isolation & Guaranteed Cleanup**: Plugin exceptions and stalled mounts (`mount-timeout`) are caught, reported via `attract:error`, and isolated so the user is never trapped on a broken overlay; `stage.replaceChildren()` guarantees clean DOM teardown on unmount.
* **Accessibility & Reduced Motion**: Saves and restores `document.activeElement` across enter/exit transitions, manages `aria` region focus on `#stage`, disables fade transitions when `prefers-reduced-motion: reduce` is enabled, and disables `<ascii-cursor>` on touch/coarse pointers or reduced-motion setups.

---

## Scene Plugin Contract (`AttractScene`)

Every scene plugin implements the `AttractScene` interface exported from `src/os/attract-mode.ts`:

```ts
export interface AttractScene {
  mount(stage: HTMLElement, signal: AbortSignal): void | Promise<void>;
  resize?(width: number, height: number): void;
  unmount(stage: HTMLElement): void;
}
```

### Included Scene Modules & Helpers

* **`DebugScene` (`src/programs/debug-scene.ts`)**: Displays live stage pixel dimensions, `devicePixelRatio`, aspect ratio, and active uptime on an optional grid background.
* **`SlideshowScene` (`src/programs/slideshow-scene.ts`)**: GPU-composited Ken Burns photo slideshow using the Web Animations API and off-thread `loadImage()` decoding.
* **`FloatingImagesScene` (`src/programs/floating-images-scene.ts`)**: Sub-pixel `translate3d` ambient physics scene with soft item-to-item steering repulsion over declarative HTML partials or templates.
* **`PlaylistScene` (`src/programs/playlist-scene.ts`)**: Composes multiple `AttractScene` instances into an automated timed rotation loop.
* **HTML Partial & Inline Template Loader (`src/programs/html-partial-scene.ts`)**: Loads external `.html` partials (`createHtmlPartialScene`) or inline `<template>` elements (`createInlineTemplateScene`) with Shadow DOM style isolation, relative URL rebasing, LRU caching, and asset preloading before fade-in.
* **Async Image Helper (`loadImage(src, signal?)` in `src/os/attract-mode.ts`)**: Downloads and off-thread decodes (`img.decode()`) images while honoring `AbortSignal` cancellation.
