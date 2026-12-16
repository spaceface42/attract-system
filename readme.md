# Pulsar

Pulsar is a zero-dependency TypeScript ambient stage and kiosk runtime built with an OS-inspired architecture.

The plan for what comes next is in [`roadmap.md`](roadmap.md).

---

## How It Fits Together

| Folder | Role | Rule |
| :--- | :--- | :--- |
| `src/os/` | Kernel: decides what happens | Never imports a program |
| `src/drivers/` | Input, visibility, media, resize, wake lock | Report only, no decisions |
| `src/lib/` | Math and placement helpers | Depends on nothing |
| `src/programs/` | Scenes and the cursor | Do the visible work |
| `src/app/` | One folder per app | Configuration and page code |

| Kernel file | Job |
| :--- | :--- |
| `lifecycle.ts` | Pure state machine; every state change goes through `transition()` |
| `attract-mode.ts` | The `<attract-mode>` element, connecting the parts |
| `scene-host.ts` | Mounting, mount timeout, resize and scene errors |
| `idle.ts` | Idle timer, pointer movement, blocking rules |
| `display.ts` | Shadow DOM, fade and focus |
| `launcher.ts` | `launch()`: starts an app from one configuration |
| `types.ts`, `scheduler.ts`, `assets.ts` | Shared contracts, the animation loop, image loading |

---

## Project Structure

`public/` is a 100% disposable build output directory (gitignored and wiped on every build). All source code, scenes, and per-app HTML entries live under `src/`:

```text
pulsar/
├── .gitignore                        # Ignores node_modules/, public/, *.tsbuildinfo, .DS_Store
├── package.json                      # Per-app build & serve scripts
├── tsconfig.json                     # Strict ES2022 compiler config (src/ -> public/pulsar/)
├── readme.md                         # This file
├── test/                             # Node tests (jsdom)
├── public/                           # Generated build output (wiped & rebuilt per app)
│   ├── index.html                    # Copied from the active src/app/<name>/index.html
│   ├── scenes/                       # Copied app partials (when used by the active app)
│   └── pulsar/                         # Compiled native ES modules (.js, .d.ts, .js.map)
└── src/
    ├── lib/                          # Pure shared math & placement helpers
    ├── os/                           # Kernel: lifecycle, attract-mode element, scheduler, assets
    ├── drivers/                      # Input, visibility, media, resize and wake lock
    ├── programs/                     # Scenes and the <ascii-cursor> overlay
    └── app/                          # Isolated app targets (each with its own HTML + boot)
        ├── spaceface/                # Full light-theme verification & scene harness
        │   ├── index.html
        │   ├── scenes/               # Spaceface HTML partials (welcome.html, slideshow.html, etc.)
        │   └── boot.ts
        ├── barebone/                 # Smallest possible app: one standby scene
        ├── demo/                     # Slideshow, audio player and floating images
        ├── demo-o/                   # Earlier demo (no build script in package.json)
        ├── starter/                  # Template for cloning new apps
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

2. **Build and serve a specific app** (wipes `public/`, compiles `src/` → `public/pulsar/`, copies that app's `index.html`, and launches `npx serve public`):
   ```bash
   # Full light-theme demo & scene harness
   npm run start:spaceface

   # Starter template (also deployed to GitHub Pages)
   npm run start:starter

   # Smallest possible app
   npm run start:barebone

   # Slideshow, audio player and floating images
   npm run start:demo

   # Standalone ASCII cursor playground
   npm run start:cursor
   ```

3. **Test** (builds, then runs `test/`; also runs in CI):
   ```bash
   npm test
   ```

4. **Build-only commands** (without starting the HTTP server):
   ```bash
   npm run build:spaceface
   npm run build:starter
   npm run build:cursor
   npm run build:barebone
   npm run build:demo
   npm run build:demo:prod   # embeds the HTML partials into index.html
   ```

5. **Serve an already-built `public/` directory:**
   ```bash
   npm run serve
   ```

### Adding a New App
1. Copy `src/app/starter/` to `src/app/<your-app>/`.
2. Update the module script path in `src/app/<your-app>/index.html` to `./pulsar/app/<your-app>/boot.js`.
3. Add `"build:<your-app>"` and `"start:<your-app>"` scripts to `package.json`.

---

## Quick Start

```ts
import '../../programs/ascii-cursor.js'; // only if the page has <ascii-cursor>
import { launch } from '../../os/launcher.js';
import { DebugScene } from '../../programs/scenes/debug-scene.js';

launch({
  timeoutMs: 60000,
  scenes: { standby: new DebugScene({ title: 'STANDBY' }) },
  initialScene: 'standby',
  onAttractStateChange: (isActive) => {
    document.getElementById('app')!.inert = isActive;
  }
});
```

`launch` uses the `<attract-mode>` element in the page, or creates one. It configures an existing `<ascii-cursor>` and hides it during standby, but does not create or import it. Anything listed in `pauseInStandby` (with `pause()` and `resume()`, such as a `SlidePlayerScene` used on the page) stands still during standby. Other options: `fadeMs`, `mountTimeoutMs`, `wakeLock`, `ignoreMedia`, `cursor`.

### Custom Stage Styling

`<attract-mode>` clones `<template id="attract-mode-template">` into its Shadow DOM when present, and uses a transparent built-in stage otherwise. A custom template must contain a `<div id="stage" tabindex="-1">`, and style `:host` as hidden and `:host(.active)` as visible. See `src/app/starter/index.html`.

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
| `wake-lock` | — | `false` | Keeps the screen on during standby. Off by default so visitors' screens can sleep. |
| `ignore-media` | — | `false` | When present, allows attract mode to trigger while `<video>` or `<audio>` is playing. |

### Instance Methods & Getters

* **`attract.setScene(scene: AttractScene | null)`**: Attaches or hot-swaps a scene plugin. Safely aborts and unmounts any active scene before mounting the replacement.
* **`attract.enter(): Promise<void>`**: Enters attract mode. Resolves once the scene is visible or the attempt has ended.
* **`attract.exit(): Promise<void>`**: Exits attract mode. The promise resolves once the stage has faded out and the scene is unmounted (or at once if attract mode is already off).
* **`attract.resetIdleTimer(): void`**: Resets the inactivity countdown.
* **`attract.signal: ReadonlySignal<boolean>`**: Read-only reactive view of the visible state (`attract.signal.value` and `attract.signal.subscribe(fn)`). It is `true` from `attract:start` to `attract:stop`, not while the scene is still mounting.
* **`attract.state`**: Lifecycle state: `disconnected`, `idle`, `mounting` (also while swapping scenes), `active`, or `exiting`.

### Custom Events

| Event Name | `e.detail` Payload | When Fired |
| :--- | :--- | :--- |
| `attract:start` | `{ wakeLockAcquired: boolean }` | Idle timeout reached (or `enter()` called) and scene mounted. |
| `attract:stop` | `null` | User input detected (`>10px` pointer move, click, key, wheel), tab hidden, or `exit()` called. Only fires after a matching `attract:start`: leaving while the scene is still mounting, or a failed mount, sends `attract:error` but no stop. |
| `attract:resize` | `{ width: number, height: number }` | Stage dimensions changed while attract mode is active. |
| `attract:visibility` | `{ hidden: boolean }` | Document visibility state changed (`visibilitychange`). |
| `attract:error` | `{ phase: 'mount' \| 'runtime' \| 'resize' \| 'unmount', error: unknown, scene: AttractScene \| null, sceneName: string \| null }` | A scene plugin threw an error or exceeded `mount-timeout`. |

---

## `<ascii-cursor>` Element API

A self-contained, Shadow DOM `<canvas>` pointer trail component (`src/programs/ascii-cursor.ts`) that renders organic, noise-modulated ASCII glyphs (`-`, `>`, `o`) on pointer movement and leaves the shared `FrameScheduler` loop once all cells decay.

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

* **Race Protection**: Each mount carries a ticket in the state machine; results from a replaced scene are ignored, and its `AbortSignal` is aborted.
* **Throttled Presence Detection**: While awake on the main page, `pointermove` resets are throttled to once every `250ms`. While in attract mode, pointer movement wakes immediately once distance exceeds `10px` (ignoring optical sensor jitter).
* **Startup & Live Media / `<iframe>` Awareness**: Scans already-playing `<video>` and `<audio>` elements on connect and listens in capture phase for `play`/`pause`/`ended` events, pausing the idle timer during playback (unless `ignore-media` is set) or while focus is inside an `<iframe>`.
* **Error Isolation & Guaranteed Cleanup**: Plugin exceptions and stalled mounts (`mount-timeout`) are caught, reported via `attract:error`, and isolated so the user is never trapped on a broken overlay; `stage.replaceChildren()` guarantees clean DOM teardown on unmount. After 3 failures in a row the idle timer stops re-arming, so a broken scene (for example a 404 on its partial) is not retried forever; `setScene()` or a successful `enter()` lifts the pause.
* **Accessibility & Reduced Motion**: Saves and restores `document.activeElement` across enter/exit transitions, manages `aria` region focus on `#stage`, disables fade transitions when `prefers-reduced-motion: reduce` is enabled, and disables `<ascii-cursor>` on touch/coarse pointers or reduced-motion setups.

---

## Scene Plugin Contract (`AttractScene`)

Defined in `src/os/types.ts`:

```ts
export interface AttractScene {
  mount(
    stage: HTMLElement,
    signal: AbortSignal,
    reportError?: (error: unknown) => void
  ): Promise<void> | void;
  resize?(width: number, height: number): void;
  unmount(stage: HTMLElement): void;
}
```

* Add nothing to the stage after `signal` is aborted.
* Use `reportError` for failures that happen after `mount()` has finished.
* Scenes are ambient: any click, key or larger pointer movement closes attract mode, so controls inside a scene cannot be used.

### Included Scene Modules & Helpers

* **`DebugScene` (`src/programs/scenes/debug-scene.ts`)**: Displays live stage pixel dimensions, `devicePixelRatio`, aspect ratio, and active uptime on an optional grid background.
* **`SlideshowScene` (`src/programs/scenes/slideshow-scene.ts`)**: GPU-composited Ken Burns photo slideshow using the Web Animations API and off-thread `loadImage()` decoding.
* **`FloatingImagesScene` (`src/programs/scenes/floating-images-scene.ts`)**: Sub-pixel `translate3d` ambient physics scene with soft item-to-item steering repulsion over declarative HTML partials or templates.
* **`PlaylistScene` (`src/programs/scenes/playlist-scene.ts`)**: Rotates scenes on a timer. `stepTimeoutMs` (default 5000) limits how long each later scene may take to mount.
* **`SlidePlayerScene` (`src/programs/scenes/slide-player-scene.ts`)**: Autoplaying slides over markup from another scene.
* **HTML Partial & Inline Template Loader (`src/programs/scenes/html-partial-scene.ts`)**: Loads external `.html` partials (`createHtmlPartialScene`) or inline `<template>` elements (`createInlineTemplateScene`) with Shadow DOM style isolation, relative URL rebasing, LRU caching, and asset preloading before fade-in. Relative URLs are rebased in `src`, `poster`, `data-src`, `srcset`, stylesheet links, `url(...)` and `@import "..."` in `<style>` blocks and inline `style` attributes, and SVG `<image>`/`<use>` references. Links (`<a href>`) are left alone, and `<script>` tags in a partial never run.
* **Async Image Helper (`loadImage(src, signal?)` in `src/os/assets.ts`, re-exported by `attract-mode.ts`)**: Downloads and off-thread decodes (`img.decode()`) images while honoring `AbortSignal` cancellation.
